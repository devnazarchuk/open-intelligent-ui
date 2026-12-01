"use client";

import { GenUIUserMessage, type UserMessageComponent } from "@openuidev/react-ui";
import { FileText } from "lucide-react";

type ContentPart = {
  type?: string;
  text?: string;
  mimeType?: string;
  data?: string;
  url?: string;
  filename?: string;
};

type AttachmentView =
  | { kind: "image"; src: string; label: string }
  | { kind: "file"; label: string };

/**
 * The default user message (GenUIUserMessage) reads only string content, so a
 * message with image parts would render as an empty bubble. This renders the
 * text and the attachments above it, and defers to the default component for
 * plain text (form submissions store extra context there).
 */
export const AttachmentUserMessage: UserMessageComponent = ({ message }) => {
  const content = message.content as unknown;
  if (typeof content === "string" || !Array.isArray(content)) {
    return <GenUIUserMessage message={message} />;
  }

  const text = content
    .flatMap((raw) => {
      const part = raw as ContentPart;
      const partText = part.type === "text" || part.type === "input_text" ? part.text : undefined;
      return typeof partText === "string" && partText.trim() ? [partText] : [];
    })
    .join("\n");

  const attachments = content.flatMap((raw): AttachmentView[] => {
    const part = raw as ContentPart;
    if (part.type === "binary" && part.mimeType?.startsWith("image/")) {
      const src = part.url?.startsWith("data:") || part.url?.startsWith("http")
        ? part.url
        : part.data
          ? `data:${part.mimeType};base64,${part.data}`
          : null;
      if (src) return [{ kind: "image", src, label: part.filename ?? "Attached image" }];
      return [];
    }
    if (part.type === "binary" && part.filename) return [{ kind: "file", label: part.filename }];
    return [];
  });

  return (
    <div className="openui-shell-thread-message-user">
      <div className="openui-genui-user-message">
        <div
          className="openui-shell-thread-message-user__content"
          data-multiline={text.includes("\n") || undefined}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          {attachments.map((attachment, index) =>
            attachment.kind === "image" ? (
              <img
                key={`${attachment.label}-${index}`}
                src={attachment.src}
                alt={attachment.label}
                className="openui-agent-thread-message-user__image"
              />
            ) : (
              <span key={`${attachment.label}-${index}`} className="openui-agent-thread-message-user__chip">
                <span className="openui-agent-thread-message-user__chip-badge" aria-hidden="true">
                  FILE
                </span>
                <span className="openui-agent-thread-message-user__chip-name">
                  <FileText size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                  {attachment.label}
                </span>
              </span>
            ),
          )}
          {text && <div style={{ whiteSpace: "pre-wrap" }}>{text}</div>}
        </div>
      </div>
    </div>
  );
};
