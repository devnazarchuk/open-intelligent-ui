import { hasAllowedOrigin } from "@/lib/same-origin";
import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import type { PromptOptions } from "@openuidev/react-lang";
import OpenAI from "openai";
import type { ReasoningEffort } from "openai/resources/shared";
import type {
  ChatCompletionChunk,
  ChatCompletionContentPart,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";
import type { ResponseInputItem } from "openai/resources/responses/responses";

// Two ways to reach a model, chosen by environment variables:
//
// OpenUI Cloud (default, THESYS_API_KEY): the Responses API on OpenUI Gateway.
// cloud: true sends this library's spec, so Gateway builds the prompt and
// validates and corrects the OpenUI Lang it streams back.
//
// Direct (LLM_BASE_URL, or the Ollama shortcuts): any OpenAI-compatible Chat
// Completions endpoint, such as OpenRouter, Ollama or LM Studio. The full
// OpenUI 1.0 prompt is built here from the same spec and prompt options, and
// the model's text is relayed as Responses events, so the browser stream is
// the same for both. The output is not corrected.
//
// Neither gets an image search tool: SearchImage finds its own photo for its query.

// Low effort answers about five times sooner with the same quality of UI;
// LLM_REASONING_EFFORT=default sends no effort at all (the model's own default).
const effortSetting = process.env.LLM_REASONING_EFFORT ?? "low";
const effort = effortSetting === "default" || effortSetting === "" ? undefined : (effortSetting as ReasoningEffort);

const useOllama = process.env.MODEL_PROVIDER === "ollama" || !!process.env.OLLAMA_MODEL;
const direct = process.env.LLM_BASE_URL
  ? { name: "LLM", baseURL: process.env.LLM_BASE_URL, apiKey: process.env.LLM_API_KEY, model: process.env.LLM_MODEL }
  : useOllama
    ? { name: "Ollama", baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1", apiKey: "ollama", model: process.env.OLLAMA_MODEL ?? "qwen3.8:27b" }
    : null;

const MAX_ITEMS = 60;
// Photos arrive as base64 data URLs, so the old 1 MB text cap is too small.
// Eight images under the per-image cap plus the conversation stay below this.
const MAX_BODY_BYTES = 12_000_000;
const MAX_OUTPUT_TOKENS = 16_000;
// A conversation is resent every turn; keep the image bill bounded even if a
// client sends a whole album, or repeats one image in every message.
const MAX_IMAGES = 8;
const MAX_IMAGE_URL_LENGTH = 1_000_000;
const IMAGE_MIME = /^image\/(jpeg|jpg|png|webp|gif)$/i;

type InputPart = { type: "text"; text: string } | { type: "image"; imageUrl: string };
type CloudPart = { type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "auto" };

// The browser sends the whole conversation each turn. Keep only user and
// assistant messages: earlier tool calls already ran on the backend, and
// trusted instructions never come from the browser. User images are kept so
// vision models see them; anything else attached to a message is dropped.
export function toInput(messages: unknown): ResponseInputItem[] | null {
  if (!Array.isArray(messages)) return null;

  // Drop what cannot be forwarded before slicing, so the limit counts
  // messages that actually reach the model.
  const kept = messages
    .flatMap((item): { role: "user" | "assistant"; content: unknown }[] => {
      if (!item || typeof item !== "object") return [];
      const { role, content } = item as { role?: unknown; content?: unknown };
      if (role !== "user" && role !== "assistant") return [];
      if (typeof content !== "string" && !Array.isArray(content)) return [];
      return [{ role, content }];
    })
    .slice(-MAX_ITEMS);

  // Walk backwards so the newest images win the budget when an old
  // conversation already used it up.
  let imageBudget = MAX_IMAGES;
  const takeImage = () => {
    if (imageBudget <= 0) return false;
    imageBudget--;
    return true;
  };

  const items: ResponseInputItem[] = [];
  for (let index = kept.length - 1; index >= 0; index--) {
    const { role, content } = kept[index];
    const parts = parseParts(content, role === "user", takeImage);
    if (parts.length > 0) items.unshift({ role, content: toCloudContent(parts) } as ResponseInputItem);
  }
  return items.length ? items : null;
}

function parseParts(content: unknown, allowImages: boolean, takeImage: () => boolean): InputPart[] {
  if (typeof content === "string") return content.trim() ? [{ type: "text", text: content }] : [];
  if (!Array.isArray(content)) return [];

  const parts: InputPart[] = [];
  for (const raw of content) {
    if (!raw || typeof raw !== "object") continue;
    const part = raw as Record<string, unknown>;

    if ((part.type === "text" || part.type === "input_text") && typeof part.text === "string") {
      if (part.text.trim()) parts.push({ type: "text", text: part.text });
      continue;
    }
    if (!allowImages) continue;

    const imageUrl =
      part.type === "binary"
        ? imageUrlOfBinary(part)
        : part.type === "image"
          ? imageUrlOfImagePart(part)
          : part.type === "input_image"
            ? imageUrlOfCloudPart(part)
            : null;
    if (imageUrl && takeImage()) parts.push({ type: "image", imageUrl });
  }
  return parts;
}

/** Responses API part the browser message format already produced: `{ type: "input_image", image_url }`. */
function imageUrlOfCloudPart(part: Record<string, unknown>): string | null {
  const url = typeof part.image_url === "string" ? part.image_url.trim() : "";
  if (!url || url.length > MAX_IMAGE_URL_LENGTH) return null;
  if (url.startsWith("data:")) return /^data:image\/[a-z0-9.+-]+;base64,/i.test(url) ? url : null;
  return /^https?:\/\//i.test(url) ? url : null;
}

/** AG-UI binary part: `{ type: "binary", mimeType, data?, url? }`. */
function imageUrlOfBinary(part: Record<string, unknown>): string | null {
  const mimeType = typeof part.mimeType === "string" ? part.mimeType.toLowerCase() : "";
  if (!IMAGE_MIME.test(mimeType)) return null;

  if (typeof part.url === "string") {
    const url = part.url.trim();
    if (url.startsWith("data:") && url.length <= MAX_IMAGE_URL_LENGTH && /^data:image\//i.test(url)) return url;
    if (/^https?:\/\//i.test(url)) return url;
  }
  if (typeof part.data === "string") {
    const data = part.data.replace(/\s/g, "");
    if (data.length > 0 && data.length <= MAX_IMAGE_URL_LENGTH && /^[A-Za-z0-9+/=]+$/.test(data)) {
      return `data:${mimeType};base64,${data}`;
    }
  }
  return null;
}

/** AG-UI image part: `{ type: "image", source: { type: "data" | "url", value } }`. */
function imageUrlOfImagePart(part: Record<string, unknown>): string | null {
  const source = part.source;
  if (!source || typeof source !== "object") return null;
  const { type, value, mimeType } = source as { type?: unknown; value?: unknown; mimeType?: unknown };
  if (typeof value !== "string") return null;

  if (type === "data" && typeof mimeType === "string" && IMAGE_MIME.test(mimeType)) {
    const data = value.replace(/\s/g, "");
    if (data.length > 0 && data.length <= MAX_IMAGE_URL_LENGTH && /^[A-Za-z0-9+/=]+$/.test(data)) {
      return `data:${mimeType.toLowerCase()};base64,${data}`;
    }
    return null;
  }
  if (type === "url") {
    const url = value.trim();
    if (url.startsWith("data:") && url.length <= MAX_IMAGE_URL_LENGTH && /^data:image\//i.test(url)) return url;
    if (/^https?:\/\//i.test(url)) return url;
  }
  return null;
}

function toCloudContent(parts: InputPart[]): string | CloudPart[] {
  if (!parts.some((part) => part.type === "image")) {
    return parts.map((part) => (part.type === "text" ? part.text : "")).join("");
  }
  return parts.flatMap((part): CloudPart[] => {
    if (part.type === "image") return [{ type: "input_image", image_url: part.imageUrl, detail: "auto" }];
    return part.text.trim() ? [{ type: "input_text", text: part.text }] : [];
  });
}

/**
 * The chat's thread ID, sent as the Gateway session ID so the thread's turns show
 * as one session in the console. Thread IDs are UUIDs; anything that is not 1 to 256
 * visible ASCII characters is dropped, because a header can't carry it (the SDK throws
 * on non-ASCII and trims spaces).
 */
function sessionIdOf(threadId: unknown): string | null {
  return typeof threadId === "string" && /^[\x21-\x7e]{1,256}$/.test(threadId) ? threadId : null;
}

/** The conversation as Chat Completions messages, with images as image_url parts. */
export function toChatMessages(input: ResponseInputItem[]): ChatCompletionMessageParam[] {
  return input.flatMap((item): ChatCompletionMessageParam[] => {
    const { role, content } = item as { role: "user" | "assistant"; content: unknown };
    if (typeof content === "string") return [{ role, content }];
    if (!Array.isArray(content)) return [];

    const cloudParts = content as CloudPart[];
    const hasImage = cloudParts.some((part) => part.type === "input_image");
    if (role !== "user" || !hasImage) {
      return [{ role, content: cloudParts.map((part) => (part.type === "input_text" ? part.text : "")).join("") }];
    }

    const parts: ChatCompletionContentPart[] = cloudParts.flatMap((part): ChatCompletionContentPart[] => {
      if (part.type === "input_image") return [{ type: "image_url", image_url: { url: part.image_url } }];
      return part.text.trim() ? [{ type: "text", text: part.text }] : [];
    });
    return [{ role, content: parts }];
  });
}

/** A Chat Completions stream as the Responses events the browser adapter reads. */
async function* asResponsesEvents(stream: AsyncIterable<ChatCompletionChunk>) {
  const id = `msg_${Date.now()}`;
  yield { type: "response.output_item.added", item: { id, type: "message", role: "assistant", content: [], status: "in_progress" }, output_index: 0 };
  let text = "";
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta?.content;
    if (!delta) continue;
    text += delta;
    yield { type: "response.output_text.delta", item_id: id, output_index: 0, content_index: 0, delta };
  }
  yield { type: "response.output_text.done", item_id: id, output_index: 0, content_index: 0, text };
  yield { type: "response.completed" };
}

/** A POST handler that answers with the given library spec and prompt options. */
export function createChatHandler(librarySpec: LibrarySpec, promptOptions: PromptOptions) {
  const backend = direct
    ? {
        kind: "direct" as const,
        name: direct.name,
        model: direct.model ?? "",
        instructions: generateSystemPrompt({ library: librarySpec, promptOptions }),
        connect: () => new OpenAI({ apiKey: direct.apiKey ?? "none", baseURL: direct.baseURL }),
        missingConfig: direct.model ? undefined : "LLM_MODEL is not set. Set it to the model id your LLM_BASE_URL serves.",
      }
    : {
        kind: "cloud" as const,
        name: "OpenUI Gateway",
        model: process.env.THESYS_MODEL ?? "openai/gpt-6.1-sol",
        instructions: generateSystemPrompt({
          cloud: true,
          library: librarySpec,
          promptOptions: { examples: promptOptions.examples, additionalRules: promptOptions.additionalRules },
        }),
        connect: () => new OpenAI({ apiKey: process.env.THESYS_API_KEY, baseURL: process.env.THESYS_BASE_URL ?? "https://api.thesys.dev/v1/embed" }),
        missingConfig: process.env.THESYS_API_KEY
          ? undefined
          : "THESYS_API_KEY is not set. Add it to .env, or set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL to use any OpenAI-compatible API.",
        provider: "thesys",
        baseUrl: process.env.THESYS_BASE_URL ?? "https://api.thesys.dev/v1/embed",
      };

  // Created on first request so the app builds without any keys set.
  let client: OpenAI | undefined;

  return async function POST(req: Request) {
    // No sign-in, so only the app's own pages may spend the Gateway key (see same-origin.ts).
    if (!hasAllowedOrigin(req)) return Response.json({ error: { message: "Not allowed." } }, { status: 403 });
    if (!req.headers.get("content-type")?.includes("application/json")) {
      return Response.json({ error: { message: "expected application/json" } }, { status: 415 });
    }
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return Response.json({ error: { message: "request body too large" } }, { status: 413 });
    }
    let input: ResponseInputItem[] | null;
    let sessionId: string | null = null;
    let requestConfig: Record<string, unknown> | null = null;
    try {
      const body = JSON.parse(raw) as { messages?: unknown; threadId?: unknown; config?: unknown };
      input = toInput(body.messages);
      sessionId = sessionIdOf(body.threadId);
      requestConfig = body.config && typeof body.config === "object" ? (body.config as Record<string, unknown>) : null;
    } catch {
      input = null;
    }
    if (!input) return Response.json({ error: { message: "messages must be a non-empty array" } }, { status: 400 });

    // Resolve backend per request so the /settings page can override env-based defaults.
    const cfg = requestConfig ?? {};
    const hasConfig = Boolean(cfg.apiKey || cfg.baseUrl || cfg.model || cfg.mode || cfg.provider);
    const useCloud = hasConfig
      ? cfg.mode === "cloud" || cfg.provider === "thesys"
      : !direct;
    const effortSetting =
      typeof cfg.reasoningEffort === "string" && cfg.reasoningEffort
        ? cfg.reasoningEffort
        : process.env.LLM_REASONING_EFFORT ?? "low";
    const effortValue = effortSetting === "default" || effortSetting === "" ? undefined : (effortSetting as ReasoningEffort);

    const backend = hasConfig
      ? useCloud
        ? {
            kind: "cloud" as const,
            name: "OpenUI Gateway",
            model: (typeof cfg.model === "string" && cfg.model) || process.env.THESYS_MODEL || "openai/gpt-6.1-sol",
            instructions: generateSystemPrompt({
              cloud: true,
              library: librarySpec,
              promptOptions: { examples: promptOptions.examples, additionalRules: promptOptions.additionalRules },
            }),
            connect: () =>
              new OpenAI({
                apiKey: (typeof cfg.apiKey === "string" && cfg.apiKey) || process.env.THESYS_API_KEY || "",
                baseURL: (typeof cfg.baseUrl === "string" && cfg.baseUrl) || process.env.THESYS_BASE_URL || "https://api.thesys.dev/v1/embed",
              }),
            missingConfig:
              (typeof cfg.apiKey === "string" && cfg.apiKey) || process.env.THESYS_API_KEY
                ? undefined
                : "THESYS_API_KEY is not set. Add it in /settings or .env.",
            provider: "thesys",
            baseUrl: (typeof cfg.baseUrl === "string" && cfg.baseUrl) || process.env.THESYS_BASE_URL || "https://api.thesys.dev/v1/embed",
          }
        : {
            kind: "direct" as const,
            name:
              cfg.provider === "ollama"
                ? "Ollama"
                : cfg.provider === "gemini"
                  ? "Gemini"
                  : cfg.provider === "openrouter"
                    ? "OpenRouter"
                    : "LLM",
            model:
              (typeof cfg.model === "string" && cfg.model) ||
              (cfg.provider === "ollama" ? process.env.OLLAMA_MODEL || "qwen3.8:27b" : process.env.LLM_MODEL || ""),
            instructions: generateSystemPrompt({ library: librarySpec, promptOptions }),
            connect: () =>
              new OpenAI({
                apiKey:
                  (typeof cfg.apiKey === "string" && cfg.apiKey) ||
                  (cfg.provider === "ollama" ? "ollama" : process.env.LLM_API_KEY || "none"),
                baseURL:
                  (typeof cfg.baseUrl === "string" && cfg.baseUrl) ||
                  (cfg.provider === "ollama"
                    ? process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1"
                    : process.env.LLM_BASE_URL || ""),
              }),
            missingConfig:
              ((typeof cfg.model === "string" && cfg.model) ||
                (cfg.provider === "ollama" ? process.env.OLLAMA_MODEL : process.env.LLM_MODEL))
                ? undefined
                : "Model is not set. Choose one in /settings.",
            provider: (typeof cfg.provider === "string" && cfg.provider) || "custom",
            baseUrl:
              (typeof cfg.baseUrl === "string" && cfg.baseUrl) ||
              (cfg.provider === "ollama"
                ? process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1"
                : process.env.LLM_BASE_URL || ""),
          }
      : direct
        ? {
            kind: "direct" as const,
            name: direct.name,
            model: direct.model ?? "",
            instructions: generateSystemPrompt({ library: librarySpec, promptOptions }),
            connect: () => new OpenAI({ apiKey: direct.apiKey ?? "none", baseURL: direct.baseURL }),
            missingConfig: direct.model ? undefined : "LLM_MODEL is not set. Set it to the model id your LLM_BASE_URL serves.",
            provider: direct.baseURL?.includes("openrouter")
              ? "openrouter"
              : direct.baseURL?.includes("generativelanguage")
                ? "gemini"
                : direct.name === "Ollama"
                  ? "ollama"
                  : "custom",
            baseUrl: direct.baseURL,
          }
        : {
            kind: "cloud" as const,
            name: "OpenUI Gateway",
            model: process.env.THESYS_MODEL ?? "openai/gpt-6.1-sol",
            instructions: generateSystemPrompt({
              cloud: true,
              library: librarySpec,
              promptOptions: { examples: promptOptions.examples, additionalRules: promptOptions.additionalRules },
            }),
            connect: () => new OpenAI({ apiKey: process.env.THESYS_API_KEY, baseURL: process.env.THESYS_BASE_URL ?? "https://api.thesys.dev/v1/embed" }),
            missingConfig: process.env.THESYS_API_KEY
              ? undefined
              : "THESYS_API_KEY is not set. Add it to .env, or set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL to use any OpenAI-compatible API.",
          };

    if (backend.missingConfig) return Response.json({ error: { message: backend.missingConfig } }, { status: 500 });

    let events: AsyncIterable<unknown>;
    try {
      const client = backend.connect();
      events =
        backend.kind === "cloud"
          ? await client.responses.create(
              {
                model: backend.model,
                instructions: backend.instructions,
                input,
                store: false,
                // The longest answers (a game in HtmlView) are about 2,500 tokens; this only stops runaways.
                max_output_tokens: MAX_OUTPUT_TOKENS,
                ...(effortValue ? { reasoning: { effort: effortValue } } : {}),
                stream: true,
              },
              {
                signal: req.signal, // propagate browser aborts
                // store is false, so without this header each turn would be its own session.
                ...(sessionId ? { headers: { "x-thesys-session-id": sessionId } } : {}),
              },
            )
          : asResponsesEvents(
              await client.chat.completions.create(
                {
                  model: backend.model,
                  messages: [{ role: "system", content: backend.instructions }, ...toChatMessages(input)],
                  stream: true,
                  // OpenRouter reads reasoning.effort; OpenAI-style servers read reasoning_effort.
                  // Gemini's OpenAI-compatible endpoint rejects the nested "reasoning" field.
                  ...(effortValue
                    ? backend.provider === "openrouter" || String(backend.baseUrl ?? "").includes("openrouter")
                      ? { reasoning_effort: effortValue, reasoning: { effort: effortValue } }
                      : { reasoning_effort: effortValue }
                    : {}),
                } as ChatCompletionCreateParamsStreaming,
                { signal: req.signal },
              ),
            );
    } catch (err) {
      // Surface upstream failures (bad key, unknown model, server not running) as an HTTP error.
      const e = err as { status?: number; message?: string };
      console.error(err);
      return Response.json({ error: { message: `${backend.name}: ${e.message ?? "upstream error"}` } }, { status: e.status ?? 502 });
    }

    // Relay the Responses events as SSE; the client parses them with openAIResponsesAdapter().
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const event of events) {
            // response.created, .in_progress and .completed each repeat the whole system prompt
            // (about 58 KB) and the account's safety_identifier; the page needs neither.
            const response = (event as { response?: Record<string, unknown> }).response;
            if (response) {
              delete response.instructions;
              delete response.safety_identifier;
            }
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            // The browser adapter ignores response.incomplete (the output cap was hit), so say so.
            if ((event as { type?: string }).type === "response.incomplete") {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", message: "The answer was cut off. Try a shorter request." })}\n\n`));
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", message })}\n\n`));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(body, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
    });
  }
}
