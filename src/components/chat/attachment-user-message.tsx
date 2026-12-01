"use client";

import { GenUIUserMessage, useThread, type UserMessageComponent } from "@openuidev/react-ui";
import { Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type ContentPart = {
  type?: string;
  text?: string;
  mimeType?: string;
  data?: string;
  url?: string;
  filename?: string;
  image_url?: string;
  name?: string;
  pages?: number;
  source?: { type?: string; value?: string; mimeType?: string };
  metadata?: { filename?: string };
};

type ImageView = { kind: "image"; src: string; label: string; index: number };
type DocumentView = {
  kind: "document";
  name: string;
  mimeType: string;
  text: string;
  pages?: number;
  index: number;
};

type Editing = DocumentView;

/**
 * The default user message (GenUIUserMessage) reads only string content, so a
 * message with attachments would render as an empty bubble. This renders text,
 * images and compact document cards, and opens an editor for a document's
 * extracted text so it can be corrected or trimmed after it was attached.
 */
export const AttachmentUserMessage: UserMessageComponent = ({ message }) => {
  const updateMessage = useThread((state) => state.updateMessage);
  const [editing, setEditing] = useState<Editing | null>(null);

  const content = message.content as unknown;
  if (typeof content === "string" || !Array.isArray(content)) {
    return <GenUIUserMessage message={message} />;
  }
  const parts = content as ContentPart[];

  const texts: string[] = [];
  const images: ImageView[] = [];
  const documents: DocumentView[] = [];

  parts.forEach((part, index) => {
    if (part.type === "text" || part.type === "input_text") {
      if (typeof part.text === "string" && part.text.trim()) texts.push(part.text);
      return;
    }

    if (part.type === "document") {
      if (typeof part.text === "string") {
        documents.push({
          kind: "document",
          name: typeof part.name === "string" && part.name ? part.name : "Document",
          mimeType: typeof part.mimeType === "string" ? part.mimeType : "text/plain",
          text: part.text,
          pages: typeof part.pages === "number" ? part.pages : undefined,
          index,
        });
      }
      return;
    }

    const image = imageOf(part);
    if (image) images.push({ kind: "image", src: image, label: filenameOf(part) ?? "Attached image", index });
  });

  const text = texts.join("\n");

  function saveEditing(nextText: string) {
    if (!editing) return;
    const next = parts.map((part, index) =>
      index === editing.index ? { ...(part as object), text: nextText } : part,
    );
    updateMessage({ ...message, content: next as never });
    setEditing(null);
  }

  return (
    <div className="openui-shell-thread-message-user">
      <div className="openui-genui-user-message">
        <div
          className="openui-shell-thread-message-user__content"
          data-multiline={text.includes("\n") || undefined}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          {text && <div style={{ whiteSpace: "pre-wrap" }}>{text}</div>}

          {images.map((image) => (
            <img
              key={`image-${image.index}`}
              src={image.src}
              alt={image.label}
              className="openui-agent-thread-message-user__image"
            />
          ))}

          {documents.map((document) => (
            <button
              key={`document-${document.index}`}
              type="button"
              className="openui-agent-thread-message-user__chip"
              title={`Open ${document.name}`}
              aria-label={`Edit ${document.name}`}
              onClick={() => setEditing(document)}
              style={{ cursor: "pointer", textAlign: "left", font: "inherit", maxWidth: "100%" }}
            >
              <span className="openui-agent-thread-message-user__chip-badge" aria-hidden="true">
                {documentBadge(document.name)}
              </span>
              <span className="openui-agent-thread-message-user__chip-name">
                {document.name}
                {document.pages ? ` · ${document.pages} page${document.pages === 1 ? "" : "s"}` : ""}
              </span>
              <Pencil size={12} aria-hidden="true" style={{ flexShrink: 0 }} />
            </button>
          ))}
        </div>
      </div>

      {editing && typeof document !== "undefined" &&
        createPortal(
          <DocumentEditor
            document={editing}
            onClose={() => setEditing(null)}
            onSave={saveEditing}
          />,
          document.body,
        )}
    </div>
  );
};

function imageOf(part: ContentPart): string | null {
  if (part.type === "binary" && typeof part.mimeType === "string" && part.mimeType.startsWith("image/")) {
    if (typeof part.url === "string" && (part.url.startsWith("data:") || part.url.startsWith("http"))) return part.url;
    if (typeof part.data === "string") return `data:${part.mimeType};base64,${part.data}`;
    return null;
  }

  if (part.type === "image" && part.source?.value) {
    if (part.source.type === "url") return part.source.value;
    if (part.source.mimeType) return `data:${part.source.mimeType};base64,${part.source.value}`;
    return null;
  }

  if (part.type === "input_image" && typeof part.image_url === "string") return part.image_url;
  return null;
}

function filenameOf(part: ContentPart) {
  return part.filename ?? part.metadata?.filename ?? undefined;
}

function documentBadge(name: string) {
  const extension = name.split(".").pop()?.toUpperCase() ?? "FILE";
  return extension.length > 4 ? extension.slice(0, 4) : extension;
}

function DocumentEditor({
  document: doc,
  onClose,
  onSave,
}: {
  document: DocumentView;
  onClose: () => void;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState(doc.text);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "rgba(15, 15, 15, 0.45)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${doc.name}`}
        style={{
          display: "flex",
          flexDirection: "column",
          width: "min(920px, 100%)",
          maxHeight: "85vh",
          overflow: "hidden",
          borderRadius: 16,
          background: "var(--openui-background, #fff)",
          color: "var(--openui-text-neutral-primary, #111)",
          boxShadow: "0 24px 70px rgba(0, 0, 0, 0.28)",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "14px 18px",
            borderBottom: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              padding: "3px 6px",
              borderRadius: 5,
              background: "var(--openui-sunk-light, #f4f4f4)",
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: 0.4,
            }}
          >
            {documentBadge(doc.name)}
          </span>
          <strong style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {doc.name}
          </strong>
          <span style={{ fontSize: 12, color: "var(--openui-text-neutral-secondary, #666)" }}>{doc.mimeType}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              border: 0,
              background: "transparent",
              color: "inherit",
              cursor: "pointer",
              fontSize: 20,
              lineHeight: 1,
              padding: 2,
            }}
          >
            ×
          </button>
        </header>

        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          aria-label={`Extracted text of ${doc.name}`}
          style={{
            flex: 1,
            minHeight: 340,
            padding: 16,
            border: 0,
            outline: "none",
            resize: "none",
            background: "var(--openui-background, #fff)",
            color: "inherit",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            fontSize: 13,
            lineHeight: 1.55,
          }}
        />

        <footer
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "12px 18px",
            borderTop: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
          }}
        >
          <span style={{ flex: 1, fontSize: 12, color: "var(--openui-text-neutral-secondary, #666)" }}>
            {draft.length.toLocaleString()} characters
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "7px 14px",
              borderRadius: 8,
              border: "1px solid var(--openui-border-default, rgba(0,0,0,0.16))",
              background: "var(--openui-background, #fff)",
              color: "inherit",
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            style={{
              padding: "7px 14px",
              borderRadius: 8,
              border: "1px solid transparent",
              background: "var(--openui-inverted-background, #111)",
              color: "var(--openui-foreground, #fff)",
              cursor: "pointer",
            }}
          >
            Save
          </button>
        </footer>
      </div>
    </div>
  );
}
