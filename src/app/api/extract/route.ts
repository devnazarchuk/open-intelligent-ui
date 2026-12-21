import {
  MAX_EXTRACT_BYTES,
  MAX_EXTRACTED_CHARS,
  UnsupportedDocumentError,
  extractDocument,
} from "@/lib/extract";
import { hasAllowedOrigin } from "@/lib/same-origin";

// Parsing a long PDF can take a few seconds; allow it to finish.
export const maxDuration = 60;

export async function POST(req: Request) {
  // The route has no sign-in, so only this app's own pages may spend its CPU.
  if (!hasAllowedOrigin(req)) {
    return Response.json({ error: { message: "Not allowed." } }, { status: 403 });
  }
  if (!req.headers.get("content-type")?.includes("multipart/form-data")) {
    return Response.json({ error: { message: "expected multipart/form-data" } }, { status: 415 });
  }

  const declaredSize = Number(req.headers.get("content-length") ?? "0");
  if (declaredSize > MAX_EXTRACT_BYTES + 1_000_000) {
    return Response.json({ error: { message: "file too large" } }, { status: 413 });
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return Response.json({ error: { message: "could not read the uploaded file" } }, { status: 400 });
  }

  if (!(file instanceof File)) {
    return Response.json({ error: { message: "file is required" } }, { status: 400 });
  }
  if (file.size > MAX_EXTRACT_BYTES) {
    return Response.json(
      { error: { message: `"${file.name}" is too large (max ${Math.round(MAX_EXTRACT_BYTES / 1_000_000)} MB).` } },
      { status: 413 },
    );
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await extractDocument(bytes, file.name, file.type);
    if (!result.text.trim()) {
      return Response.json(
        { error: { message: `No text found in "${file.name}". Scanned PDFs need OCR; try a text-based file instead.` } },
        { status: 422 },
      );
    }

    const truncated = result.text.length > MAX_EXTRACTED_CHARS;
    return Response.json({
      text: truncated ? result.text.slice(0, MAX_EXTRACTED_CHARS) : result.text,
      pages: result.pages,
      truncated,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not read this file.";
    return Response.json(
      { error: { message } },
      { status: err instanceof UnsupportedDocumentError ? 415 : 422 },
    );
  }
}
