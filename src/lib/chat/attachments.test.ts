import { describe, expect, it } from "vitest";
import { attachmentsToContent, type Attachment } from "./attachments";

const image: Attachment = {
  id: "img-1",
  kind: "image",
  name: "photo.png",
  mimeType: "image/png",
  data: "aGVsbG8=",
};

const textFile: Attachment = {
  id: "txt-1",
  kind: "text",
  name: "notes.md",
  mimeType: "text/markdown",
  text: "# Notes\n\nhello",
};

describe("attachmentsToContent", () => {
  it("returns plain text when nothing is attached", () => {
    expect(attachmentsToContent("  hello  ", [])).toBe("hello");
  });

  it("folds text files into the prompt", () => {
    const content = attachmentsToContent("summarise", [textFile]);
    expect(content).toContain("summarise");
    expect(content).toContain('Attached file "notes.md"');
    expect(content).toContain("```\n# Notes\n\nhello\n```");
  });

  it("uses a longer fence when the file already contains one", () => {
    const content = attachmentsToContent("", [{ ...textFile, text: "```js\ncode\n```" }]);
    expect(content).toContain("~~~~\n```js\ncode\n```\n~~~~");
  });

  it("keeps images as binary parts next to the text", () => {
    expect(attachmentsToContent("describe", [image])).toEqual([
      { type: "text", text: "describe" },
      { type: "binary", mimeType: "image/png", data: "aGVsbG8=", filename: "photo.png" },
    ]);
  });

  it("allows sending an image with no text", () => {
    expect(attachmentsToContent("   ", [image])).toEqual([
      { type: "binary", mimeType: "image/png", data: "aGVsbG8=", filename: "photo.png" },
    ]);
  });
});
