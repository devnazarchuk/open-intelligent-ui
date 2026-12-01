import type { Message } from "@openuidev/react-ui";
import { describe, expect, it } from "vitest";
import { attachmentMessageFormat, expandDocuments } from "./message-format";

const userMessage = (content: Message["content"]): Message =>
  ({ id: "m1", role: "user", content }) as Message;

describe("expandDocuments", () => {
  it("leaves plain string messages alone", () => {
    const messages = [userMessage("hello")];
    expect(expandDocuments(messages)).toEqual(messages);
  });

  it("turns a document part into text with a filename header", () => {
    const messages = [
      userMessage([
        { type: "text", text: "summarise" },
        {
          type: "document",
          name: "report.pdf",
          mimeType: "application/pdf",
          text: "First page.\n\nSecond page.",
        } as never,
      ]),
    ];

    expect(expandDocuments(messages)[0].content).toEqual([
      { type: "text", text: "summarise" },
      {
        type: "text",
        text: 'Attached file "report.pdf" (application/pdf):\n\nFirst page.\n\nSecond page.',
      },
    ]);
  });

  it("keeps binary image parts untouched", () => {
    const image = { type: "binary", mimeType: "image/png", data: "aGVsbG8=", filename: "photo.png" } as const;
    const messages = [userMessage([image])];
    expect(expandDocuments(messages)[0].content).toEqual([image]);
  });
});

describe("attachmentMessageFormat", () => {
  it("sends documents as input_text parts", () => {
    const api = attachmentMessageFormat.toApi([
      userMessage([
        {
          type: "document",
          name: "notes.md",
          mimeType: "text/markdown",
          text: "# Notes",
        } as never,
      ]),
    ]);

    expect(api).toEqual([
      {
        role: "user",
        type: "message",
        content: [{ type: "input_text", text: 'Attached file "notes.md" (text/markdown):\n\n# Notes' }],
      },
    ]);
  });
});
