// Attachments in the browser: the composer reads files, shrinks photos and
// forwards them with the next message. Images travel as base64 binary parts;
// text files are folded into the prompt because every supported model accepts
// text, while file parts differ between providers.

export const MAX_ATTACHMENTS = 4;
// Vision models downscale photos anyway; 1280px keeps detail without making a
// request or a localStorage thread several megabytes.
export const MAX_IMAGE_SIDE = 1280;
export const MAX_IMAGE_CHARS = 900_000;
export const MAX_TEXT_CHARS = 100_000;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const TEXT_EXTENSIONS =
  /\.(txt|text|md|markdown|json|jsonc|csv|tsv|ya?ml|xml|html?|css|scss|js|jsx|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|sh|bash|zsh|sql|log|ini|toml|env|conf|cfg)$/i;

export type ImageAttachment = {
  id: string;
  kind: "image";
  name: string;
  mimeType: string;
  /** Base64 payload without the `data:` prefix. */
  data: string;
};

export type TextAttachment = {
  id: string;
  kind: "text";
  name: string;
  mimeType: string;
  text: string;
};

export type Attachment = ImageAttachment | TextAttachment;

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "binary"; mimeType: string; data: string; filename: string };

export function isImageFile(file: File) {
  return IMAGE_TYPES.has(file.type.toLowerCase()) || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
}

export function isTextFile(file: File) {
  return file.type.startsWith("text/") || TEXT_EXTENSIONS.test(file.name);
}

/** A short, readable reason to show in the composer when a file cannot be attached. */
export function unsupportedFileMessage(name: string) {
  return `"${name}" is not supported. Attach images or text files (txt, md, csv, json, code).`;
}

/**
 * Turn the draft and its attachments into the AG-UI content the chat store
 * accepts. Text files become fenced blocks; images stay binary so the provider
 * receives them as image input rather than as a wall of base64.
 */
export function attachmentsToContent(text: string, attachments: Attachment[]): string | ContentPart[] {
  const textFiles = attachments.filter((a): a is TextAttachment => a.kind === "text");
  const images = attachments.filter((a): a is ImageAttachment => a.kind === "image");

  const prompt = [text.trim(), ...textFiles.map(textFileBlock)].filter(Boolean).join("\n\n");
  if (images.length === 0) return prompt;

  const parts: ContentPart[] = [];
  if (prompt) parts.push({ type: "text", text: prompt });
  for (const image of images) {
    parts.push({ type: "binary", mimeType: image.mimeType, data: image.data, filename: image.name });
  }
  return parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts;
}

function textFileBlock(file: TextAttachment) {
  // Use a fence the file does not contain, so its own code blocks stay intact.
  const fence = file.text.includes("```") ? "~~~~" : "```";
  return `Attached file "${file.name}":\n${fence}\n${file.text.replace(/\s+$/, "")}\n${fence}`;
}

/** Read one file into an attachment, or throw a message suitable for the composer. */
export async function readAttachment(file: File): Promise<Attachment> {
  const id = crypto.randomUUID();

  if (isImageFile(file)) {
    const { mimeType, data } = await compressImage(file);
    return { id, kind: "image", name: file.name, mimeType, data };
  }

  if (isTextFile(file)) {
    if (file.size > 4_000_000) throw new Error(`"${file.name}" is too large (max 4 MB).`);
    const text = await file.text();
    return {
      id,
      kind: "text",
      name: file.name,
      mimeType: file.type || "text/plain",
      text: text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n[file truncated]` : text,
    };
  }

  throw new Error(unsupportedFileMessage(file.name));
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
