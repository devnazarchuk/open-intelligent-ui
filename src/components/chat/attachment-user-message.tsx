"use client";

import { Button, GenUIUserMessage, useThread, type UserMessageComponent } from "@openuidev/react-ui";
import { Pencil } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { attachmentBadge } from "@/lib/chat/attachments";
import { useDialog } from "@/lib/components/use-dialog";
import "./chat.css";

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
          className="openui-shell-thread-message-user__content chat-user-content"
          data-multiline={text.includes("\n") || undefined}
        >
          {text && <div className="chat-user-text">{text}</div>}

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
              className="openui-agent-thread-message-user__chip chat-doc-chip"
              title={`Open ${document.name}`}
              aria-label={`Edit ${document.name}`}
              onClick={() => setEditing(document)}
            >
              <span className="openui-agent-thread-message-user__chip-badge" aria-hidden="true">
                {attachmentBadge(document.name)}
              </span>
              <span className="openui-agent-thread-message-user__chip-name">
                {document.name}
                {document.pages ? ` · ${document.pages} page${document.pages === 1 ? "" : "s"}` : ""}
              </span>
              <Pencil size={12} aria-hidden="true" className="chat-doc-chip__icon" />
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
    return safeImageUrl(part.url) ?? dataUri(part.mimeType, part.data);
  }

  if (part.type === "image" && part.source) {
    if (part.source.type === "url") return safeImageUrl(part.source.value);
    if (part.source.type === "data") return dataUri(part.source.mimeType, part.source.value);
    return null;
  }

  if (part.type === "input_image" && typeof part.image_url === "string") return safeImageUrl(part.image_url);
  return null;
}

function filenameOf(part: ContentPart) {
  return part.filename ?? part.metadata?.filename ?? undefined;
}

// The library's user-message renderer vets sources before they reach the DOM;
// an override has to do the same, so an image cannot smuggle in svg or html.
const IMAGE_MIME = /^image\/(jpeg|png|webp|gif)$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function dataUri(mimeType: string | undefined, value: string | undefined) {
  if (!mimeType || !IMAGE_MIME.test(mimeType) || !value) return null;
  return BASE64.test(value.replace(/\s/g, "")) ? `data:${mimeType};base64,${value}` : null;
}

function safeImageUrl(raw: string | undefined) {
  if (!raw) return null;
  if (raw.startsWith("data:")) {
    return /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(raw) ? raw : null;
  }
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? raw : null;
  } catch {
    // A relative URL resolves against this app, so it cannot carry a scheme.
    return raw.startsWith("/") ? raw : null;
  }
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
  const panelRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(doc.text);
  useDialog(panelRef, true, onClose);

  return (
    <div
      role="presentation"
      className="chat-doc-dialog"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${doc.name}`}
        tabIndex={-1}
        className="chat-doc-dialog__panel"
      >
        <header className="chat-doc-dialog__header">
          <span className="chat-doc-dialog__badge" aria-hidden="true">
            {attachmentBadge(doc.name)}
          </span>
          <strong className="chat-doc-dialog__title">{doc.name}</strong>
          <span className="chat-doc-dialog__mime">{doc.mimeType}</span>
          <button type="button" onClick={onClose} aria-label="Close" className="chat-doc-dialog__close">
            ×
          </button>
        </header>

        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          aria-label={`Extracted text of ${doc.name}`}
          className="chat-doc-dialog__text"
        />

        <footer className="chat-doc-dialog__footer">
          <span className="chat-doc-dialog__count">{draft.length.toLocaleString()} characters</span>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(draft)}>Save</Button>
        </footer>
      </div>
    </div>
  );
}
