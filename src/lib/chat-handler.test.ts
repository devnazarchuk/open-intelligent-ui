import { describe, expect, it } from "vitest";
import { toChatMessages, toInput } from "./chat-handler";

const imageUrl = "data:image/png;base64,aGVsbG8=";

describe("toInput", () => {
  it("keeps user and assistant text and drops other roles", () => {
    const input = toInput([
      { role: "system", content: "ignore me" },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
      { role: "tool", content: "result" },
    ]);
    expect(input).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ]);
  });

  it("accepts the image parts the browser message format sends", () => {
    const input = toInput([
      {
        role: "user",
        content: [
          { type: "input_text", text: "what is this?" },
          { type: "input_image", image_url: imageUrl },
        ],
      },
    ]);
    expect(input).toEqual([
      {
        role: "user",
        content: [
          { type: "input_text", text: "what is this?" },
          { type: "input_image", image_url: imageUrl, detail: "auto" },
        ],
      },
    ]);
  });

  it("turns an AG-UI binary part into a data URL", () => {
    const input = toInput([
      {
        role: "user",
        content: [{ type: "binary", mimeType: "image/webp", data: "aGVsbG8=", filename: "photo.webp" }],
      },
    ]);
    expect(input).toEqual([
      { role: "user", content: [{ type: "input_image", image_url: "data:image/webp;base64,aGVsbG8=", detail: "auto" }] },
    ]);
  });

  it("drops images on assistant messages", () => {
    const input = toInput([
      {
        role: "assistant",
        content: [
          { type: "input_text", text: "done" },
          { type: "input_image", image_url: imageUrl },
        ],
      },
    ]);
    expect(input).toEqual([{ role: "assistant", content: "done" }]);
  });

  it("rejects URLs and MIME types that are not images", () => {
    expect(toInput([{ role: "user", content: [{ type: "input_image", image_url: "javascript:alert(1)" }] }])).toBeNull();
    expect(
      toInput([{ role: "user", content: [{ type: "binary", mimeType: "text/plain", data: "aGVsbG8=" }] }]),
    ).toBeNull();
  });
});

describe("toChatMessages", () => {
  it("sends images as image_url parts on user messages", () => {
    const input = toInput([
      {
        role: "user",
        content: [
          { type: "text", text: "describe" },
          { type: "binary", mimeType: "image/png", data: "aGVsbG8=" },
        ],
      },
    ]);
    expect(input).not.toBeNull();
    expect(toChatMessages(input!)).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "describe" },
          { type: "image_url", image_url: { url: imageUrl } },
        ],
      },
    ]);
  });

  it("flattens text-only conversations to strings", () => {
    const input = toInput([{ role: "user", content: [{ type: "input_text", text: "hello" }] }]);
    expect(toChatMessages(input!)).toEqual([{ role: "user", content: "hello" }]);
  });
});
