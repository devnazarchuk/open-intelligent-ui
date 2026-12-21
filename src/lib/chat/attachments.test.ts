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
  kind: "document",
  name: "notes.md",
  mimeType: "text/markdown",
  text: "# Notes\n\nhello",
};

describe("attachmentsToContent", () => {
  it("returns plain text when nothing is attached", () => {
    expect(attachmentsToContent("  hello  ", [])).toBe("hello");
  });

  it("keeps text files as document parts instead of folding them into the prompt", () => {
    expect(attachmentsToContent("summarise", [textFile])).toEqual([
      { type: "text", text: "summarise" },
      { type: "document", name: "notes.md", mimeType: "text/markdown", text: "# Notes\n\nhello" },
    ]);
  });

  it("lets a document be sent on its own", () => {
    expect(attachmentsToContent("   ", [textFile])).toEqual([
      { type: "document", name: "notes.md", mimeType: "text/markdown", text: "# Notes\n\nhello" },
    ]);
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
