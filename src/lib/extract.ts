// Server-side document text extraction. The browser cannot parse PDF, DOCX and
// the other office formats without loading several megabytes of worker code, so
// it uploads the file here and receives plain text. The chat then works with
// every text-capable model, without relying on provider-specific file inputs.

import type JSZip from "jszip";

export const MAX_EXTRACT_BYTES = 20_000_000;
export const MAX_EXTRACTED_CHARS = 100_000;

export type ExtractedDocument = {
  text: string;
  pages?: number;
};

export class UnsupportedDocumentError extends Error {}

/** Extract readable text from a known document format, keyed by its extension. */
export async function extractDocument(bytes: Uint8Array, name: string, mimeType: string): Promise<ExtractedDocument> {
  const extension = extensionOf(name, mimeType);

  switch (extension) {
    case "pdf":
      return extractPdf(bytes);
    case "docx":
      return extractDocx(bytes);
    case "xlsx":
      return extractXlsx(bytes);
    case "pptx":
      return extractPptx(bytes);
    case "odt":
    case "ods":
    case "odp":
      return extractOdf(bytes);
    case "rtf":
      return extractRtf(bytes);
    case "epub":
      return extractEpub(bytes);
    default:
      throw new UnsupportedDocumentError(
        `"${name}" is not supported. Attach images, text files, or documents (PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB).`,
      );
  }
}

function extensionOf(name: string, mimeType: string) {
  const fromName = name.split(".").pop()?.toLowerCase();
  if (fromName && fromName !== name.toLowerCase()) return fromName;

  switch (mimeType) {
    case "application/pdf":
      return "pdf";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "docx";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return "xlsx";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return "pptx";
    case "application/vnd.oasis.opendocument.text":
      return "odt";
    case "application/vnd.oasis.opendocument.spreadsheet":
      return "ods";
    case "application/vnd.oasis.opendocument.presentation":
      return "odp";
    case "application/rtf":
    case "text/rtf":
      return "rtf";
    case "application/epub+zip":
      return "epub";
    default:
      return "";
  }
}

async function extractPdf(bytes: Uint8Array): Promise<ExtractedDocument> {
  const { extractText } = await import("unpdf");
  const result = await extractText(bytes, { mergePages: true });
  return { text: normalizeText(result.text), pages: result.totalPages };
}

async function extractDocx(bytes: Uint8Array): Promise<ExtractedDocument> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return { text: normalizeText(result.value) };
}

async function extractXlsx(bytes: Uint8Array): Promise<ExtractedDocument> {
  const { default: readXlsxFile } = await import("read-excel-file/node");
  const sheets = await readXlsxFile(Buffer.from(bytes));

  const blocks = sheets.map(({ sheet, data }) => {
    const rows = data.map((row) => row.map((cell) => cellText(cell)).join("\t"));
    return `[Sheet: ${sheet}]\n${rows.join("\n")}`;
  });
  return { text: normalizeText(blocks.join("\n\n")), pages: sheets.length };
}

async function extractPptx(bytes: Uint8Array): Promise<ExtractedDocument> {
  const zip = await openZip(bytes);
  const slides = Object.keys(zip.files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/i.test(path))
    .sort((a, b) => slideNumber(a) - slideNumber(b));

  const blocks: string[] = [];
  for (const [index, path] of slides.entries()) {
    const xml = await zip.file(path)?.async("string");
    if (xml) blocks.push(`[Slide ${index + 1}]\n${xmlText(xml)}`);
  }
  return { text: normalizeText(blocks.join("\n\n")), pages: slides.length };
}

async function extractOdf(bytes: Uint8Array): Promise<ExtractedDocument> {
  const zip = await openZip(bytes);
  const content = await zip.file("content.xml")?.async("string");
  if (!content) throw new Error("This OpenDocument file has no readable content.");
  return { text: normalizeText(xmlText(content)) };
}

async function extractEpub(bytes: Uint8Array): Promise<ExtractedDocument> {
  const zip = await openZip(bytes);
  const container = await zip.file("META-INF/container.xml")?.async("string");
  const rootPath = container?.match(/full-path="([^"]+)"/i)?.[1];
  if (!rootPath) throw new Error("This EPUB has no table of contents.");

  const opf = await zip.file(rootPath)?.async("string");
  if (!opf) throw new Error("This EPUB has no package document.");

  const base = rootPath.includes("/") ? rootPath.slice(0, rootPath.lastIndexOf("/") + 1) : "";
  const manifest = new Map<string, string>();
  for (const tag of opf.match(/<item\b[^>]*>/gi) ?? []) {
    const id = attribute(tag, "id");
    const href = attribute(tag, "href");
    if (id && href) manifest.set(id, href);
  }

  const spine = [...opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"/gi)].map((match) => match[1]);
  const blocks: string[] = [];
  for (const id of spine) {
    const href = manifest.get(id);
    if (!href) continue;
    const path = resolvePath(base + href);
    const page = await zip.file(path)?.async("string");
    if (!page) continue;
    const body = page.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? page;
    const text = xmlText(body);
    if (text) blocks.push(text);
  }
  return { text: normalizeText(blocks.join("\n\n")), pages: blocks.length };
}

function extractRtf(bytes: Uint8Array): ExtractedDocument {
  // RTF is ASCII with escaped code-page bytes. A full parser is unnecessary:
  // strip control words, honour paragraph and tab markers, decode escapes.
  const raw = new TextDecoder("latin1").decode(bytes);
  const text = raw
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, code: string) => String.fromCharCode(((Number(code) % 65536) + 65536) % 65536))
    .replace(/\\par[d]?\b/gi, "\n")
    .replace(/\\line\b/gi, "\n")
    .replace(/\\tab\b/gi, "\t")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/\\[\\{}]/g, (match) => match.slice(1))
    .replace(/[{}]/g, "");
  return { text: normalizeText(text) };
}

async function openZip(bytes: Uint8Array): Promise<JSZip> {
  const { default: JSZip } = await import("jszip");
  return JSZip.loadAsync(bytes);
}

function slideNumber(path: string) {
  return Number(path.match(/slide(\d+)\.xml$/i)?.[1] ?? 0);
}

function attribute(tag: string, name: string) {
  return tag.match(new RegExp(`\\b${name}="([^"]*)"`, "i"))?.[1];
}

function resolvePath(path: string) {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

/**
 * Turn markup into readable text. Paragraph-ish closing tags become newlines,
 * breaks and tabs are kept, everything else is stripped.
 */
export function xmlText(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<\/(?:p|div|h[1-6]|li|tr|table:table-row|table:table-cell|text:p|text:h|office:text)>/gi, "\n")
      .replace(/<(?:br|text:line-break|w:br)\b[^>]*\/?>/gi, "\n")
      .replace(/<(?:text:tab|w:tab)\b[^>]*\/?>/gi, "\t")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function decodeEntities(text: string) {
  return text
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&amp;/gi, "&");
}

function cellText(cell: unknown) {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).replace(/\s+/g, " ").trim();
}

function normalizeText(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
