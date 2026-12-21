// Attachments in the browser: the composer reads files, shrinks photos and
// forwards them with the next message. Images travel as base64 binary parts.
// Text and documents travel as a `document` part, which the message format
// expands into text for the model but the chat renders as a compact file card.

import { withBase } from "@/lib/base-path";

export const MAX_ATTACHMENTS = 4;
// Vision models downscale photos anyway; 1280px keeps detail without making a
// request or a localStorage thread several megabytes.
export const MAX_IMAGE_SIDE = 1280;
export const MAX_IMAGE_CHARS = 900_000;
export const MAX_TEXT_CHARS = 100_000;
export const MAX_TEXT_BYTES = 4_000_000;
export const MAX_DOCUMENT_BYTES = 20_000_000;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const TEXT_EXTENSIONS =
  /\.(txt|text|md|markdown|json|jsonc|csv|tsv|ya?ml|xml|html?|css|scss|js|jsx|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|sh|bash|zsh|sql|log|ini|toml|env|conf|cfg)$/i;

const DOCUMENT_EXTENSIONS = /\.(pdf|docx|xlsx|pptx|odt|ods|odp|rtf|epub)$/i;

export type ImageAttachment = {
  id: string;
  kind: "image";
  name: string;
  mimeType: string;
  /** Base64 payload without the `data:` prefix. */
  data: string;
};

export type DocumentAttachment = {
  id: string;
  kind: "document";
  name: string;
  mimeType: string;
  /** Extracted or original plain text, ready to send to the model. */
  text: string;
  pages?: number;
  /** True when the text was cut to MAX_TEXT_CHARS. */
  truncated?: boolean;
};

export type Attachment = ImageAttachment | DocumentAttachment;

/** Short badge for a file chip: the upper-case extension, at most four characters. */
export function attachmentBadge(name: string) {
  const extension = name.split(".").pop()?.toUpperCase() ?? "FILE";
  return extension.length > 4 ? extension.slice(0, 4) : extension;
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "binary"; mimeType: string; data: string; filename: string }
  | { type: "document"; name: string; mimeType: string; text: string; pages?: number };

export function isImageFile(file: File) {
  return IMAGE_TYPES.has(file.type.toLowerCase()) || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
}

export function isTextFile(file: File) {
  return file.type.startsWith("text/") || TEXT_EXTENSIONS.test(file.name);
}

export function isDocumentFile(file: File) {
  return DOCUMENT_EXTENSIONS.test(file.name);
}

/** A short, readable reason to show in the composer when a file cannot be attached. */
export function unsupportedFileMessage(name: string) {
  return `"${name}" is not supported. Attach images, text files, or documents (PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB).`;
}

/**
 * Turn the draft and its attachments into the AG-UI content the chat store
 * accepts. Documents become `document` parts so the chat can show a file card
 * instead of a wall of text; the message format expands them for the model.
 */
export function attachmentsToContent(text: string, attachments: Attachment[]): string | ContentPart[] {
  const documents = attachments.filter((a): a is DocumentAttachment => a.kind === "document");
  const images = attachments.filter((a): a is ImageAttachment => a.kind === "image");

  const parts: ContentPart[] = [];
  if (text.trim()) parts.push({ type: "text", text: text.trim() });
  for (const document of documents) {
    parts.push({
      type: "document",
      name: document.name,
      mimeType: document.mimeType,
      text: document.text,
      ...(document.pages ? { pages: document.pages } : {}),
    });
  }
  for (const image of images) {
    parts.push({ type: "binary", mimeType: image.mimeType, data: image.data, filename: image.name });
  }

  if (parts.length === 1 && parts[0].type === "text") return parts[0].text;
  return parts;
}

/** Read one file into an attachment, or throw a message suitable for the composer. */
export async function readAttachment(file: File): Promise<Attachment> {
  const id = crypto.randomUUID();

  if (isImageFile(file)) {
    const { mimeType, data } = await compressImage(file);
    return { id, kind: "image", name: file.name, mimeType, data };
  }

  if (isDocumentFile(file)) {
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error(`"${file.name}" is too large (max ${Math.round(MAX_DOCUMENT_BYTES / 1_000_000)} MB).`);
    }
    const document = await extractDocument(file);
    if (!document.text.trim()) {
      throw new Error(`No text found in "${file.name}". Scanned PDFs need OCR; try a text-based file instead.`);
    }
    return {
      id,
      kind: "document",
      name: file.name,
      mimeType: file.type || mimeTypeForName(file.name),
      text: clampText(document.text),
      pages: document.pages,
      truncated: document.truncated || document.text.length > MAX_TEXT_CHARS,
    };
  }

  if (isTextFile(file)) {
    if (file.size > MAX_TEXT_BYTES) {
      throw new Error(`"${file.name}" is too large (max ${Math.round(MAX_TEXT_BYTES / 1_000_000)} MB).`);
    }
    return {
      id,
      kind: "document",
      name: file.name,
      mimeType: file.type || "text/plain",
      text: clampText(await file.text()),
    };
  }

  // Old binary Office files need a converter the browser does not run.
  if (/\.(doc|xls|ppt)$/i.test(file.name)) {
    throw new Error(`"${file.name}" is an old Office file. Save it as ${file.name.replace(/\.(doc|xls|ppt)$/i, (ext) => (ext.toLowerCase() === ".doc" ? ".docx" : ext.toLowerCase() === ".xls" ? ".xlsx" : ".pptx"))} or PDF and try again.`);
  }

  throw new Error(unsupportedFileMessage(file.name));
}

type Extracted = { text: string; pages?: number; truncated?: boolean };

/** Ask the server to pull text out of a PDF, DOCX, spreadsheet, deck or e-book. */
async function extractDocument(file: File): Promise<Extracted> {
  const form = new FormData();
  form.append("file", file);

  let response: Response;
  try {
    response = await fetch(withBase("/api/extract"), { method: "POST", body: form });
  } catch {
    throw new Error(`Could not read "${file.name}". Check your connection and try again.`);
  }

  const data = (await response.json().catch(() => null)) as
    | { text?: unknown; pages?: unknown; truncated?: unknown; error?: { message?: string } | string }
    | null;
  if (!response.ok) {
    const message = typeof data?.error === "string" ? data.error : data?.error?.message;
    throw new Error(message || `Could not read "${file.name}".`);
  }

  return {
    text: typeof data?.text === "string" ? data.text : "",
    pages: typeof data?.pages === "number" ? data.pages : undefined,
    truncated: data?.truncated === true,
  };
}

function clampText(text: string) {
  return text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n[file truncated]` : text;
}

function mimeTypeForName(name: string) {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  switch (extension) {
    case "pdf":
      return "application/pdf";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case "odt":
      return "application/vnd.oasis.opendocument.text";
    case "ods":
      return "application/vnd.oasis.opendocument.spreadsheet";
    case "odp":
      return "application/vnd.oasis.opendocument.presentation";
    case "rtf":
      return "application/rtf";
    case "epub":
      return "application/epub+zip";
    default:
      return "text/plain";
  }
}

/** Resize and re-encode a photo so one request stays small enough to stream. */
async function compressImage(file: File): Promise<{ mimeType: string; data: string }> {
  const image = await loadImage(file);
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot process images.");
    ctx.drawImage(image.source, 0, 0, width, height);

    // WebP is small and understood by Gemini, OpenRouter and OpenAI. Browsers
    // without it silently fall back to PNG, which is still valid. Tighten the
    // quality before switching format, and keep one image under ~900 KB.
    let dataUrl = canvas.toDataURL("image/webp", 0.85);
    if (dataUrl.length > MAX_IMAGE_CHARS) dataUrl = canvas.toDataURL("image/webp", 0.7);
    if (dataUrl.length > MAX_IMAGE_CHARS) dataUrl = canvas.toDataURL("image/jpeg", 0.75);
    if (dataUrl.length > MAX_IMAGE_CHARS) dataUrl = canvas.toDataURL("image/jpeg", 0.6);

    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
    if (!match) throw new Error(`Could not read "${file.name}". Try another image.`);
    return { mimeType: match[1], data: match[2] };
  } finally {
    image.release();
  }
}

type LoadedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

async function loadImage(file: File): Promise<LoadedImage> {
  try {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close(),
    };
  } catch {
    // Some browsers cannot allocate an ImageBitmap for a file they can still
    // draw from an <img>. Headless Chromium does this even for tiny PNGs.
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(`Could not read "${file.name}". Try another image.`));
      element.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
