"use client";

import { IconButton, useThread } from "@openuidev/react-ui";
import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import {
  MAX_ATTACHMENTS,
  attachmentsToContent,
  readAttachment,
  unsupportedFileMessage,
  type Attachment,
} from "@/lib/chat/attachments";

type AttachmentComposerProps = {
  variant: "welcome" | "thread";
  placeholder?: string;
};

const filePickerAccept = "image/*,text/*,.md,.markdown,.json,.jsonc,.csv,.tsv,.yaml,.yml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.c,.h,.cpp,.hpp,.cs,.sh,.bash,.zsh,.sql,.log,.ini,.toml,.env,.conf,.cfg,.pdf,.docx,.xlsx,.pptx,.odt,.ods,.odp,.rtf,.epub";

/**
 * The built-in composer is text-only. This one keeps its markup and classes so
 * it looks native, and adds image/text-file attachments. Both the welcome
 * composer and the thread composer use it, so attaching works before and after
 * the first message.
 */
export function AttachmentComposer({ variant, placeholder = "Ask anything..." }: AttachmentComposerProps) {
  const welcome = variant === "welcome";
  const processMessage = useThread((state) => state.processMessage);
  const cancelMessage = useThread((state) => state.cancelMessage);
  const isRunning = useThread((state) => state.isRunning);
  const isLoadingMessages = useThread((state) => state.isLoadingMessages);

  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const boxClass = welcome ? "openui-agent-desktop-welcome-composer" : "openui-agent-thread-composer__input-wrapper";
  const inputClass = welcome ? "openui-agent-desktop-welcome-composer__input" : "openui-agent-thread-composer__input";
  const actionClass = welcome ? "openui-agent-desktop-welcome-composer__action-bar" : "openui-agent-thread-composer__action-bar";
  const submitClass = welcome
    ? "openui-agent-desktop-welcome-composer__submit-button"
    : "openui-agent-thread-composer__submit-button";

  const canSend = (text.trim().length > 0 || attachments.length > 0) && !isRunning && !isLoadingMessages && !busy;

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "0px";
    input.style.height = `${Math.max(input.scrollHeight, welcome ? 32 : 20)}px`;
  }, [text, welcome]);

  async function addFiles(files: Iterable<File>) {
    const list = Array.from(files);
    if (list.length === 0) return;

    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      setError(`You can attach up to ${MAX_ATTACHMENTS} files at a time.`);
      return;
    }

    setBusy(true);
    setError(null);
    const added: Attachment[] = [];
    const problems: string[] = [];

    for (const file of list.slice(0, room)) {
      try {
        added.push(await readAttachment(file));
      } catch (err) {
        problems.push(err instanceof Error ? err.message : unsupportedFileMessage(file.name));
      }
    }

    setAttachments((current) => [...current, ...added].slice(0, MAX_ATTACHMENTS));
    if (list.length > room) problems.push(`Only ${MAX_ATTACHMENTS} files can be attached at a time.`);
    setError(problems.length > 0 ? problems.join(" ") : null);
    setBusy(false);
  }

  function handleSubmit() {
    if (!canSend) return;
    void processMessage({ role: "user", content: attachmentsToContent(text, attachments) as never });
    setText("");
    setAttachments([]);
    setError(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    handleSubmit();
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    void addFiles(event.dataTransfer.files);
  }

  return (
    <div
      className={welcome ? undefined : "openui-agent-thread-composer"}
      data-drafting={text.length > 0 || attachments.length > 0 || undefined}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
      style={welcome ? { width: "100%", maxWidth: 728, display: "flex", flexDirection: "column", gap: 8 } : undefined}
    >
      {attachments.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {attachments.map((attachment) => (
            <div key={attachment.id} style={{ position: "relative" }}>
              {attachment.kind === "image" ? (
                <img
                  src={`data:${attachment.mimeType};base64,${attachment.data}`}
                  alt={attachment.name}
                  title={attachment.name}
                  style={{
                    width: 56,
                    height: 56,
                    objectFit: "cover",
                    borderRadius: 10,
                    border: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
                    display: "block",
                  }}
                />
              ) : (
                <div
                  title={attachment.name}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    height: 56,
                    maxWidth: 210,
                    padding: "0 10px",
                    borderRadius: 10,
                    border: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
                    background: "var(--openui-background, #fff)",
                    color: "var(--openui-text-neutral-primary, #111)",
                    fontSize: 12,
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      flexShrink: 0,
                      padding: "3px 5px",
                      borderRadius: 5,
                      background: "var(--openui-sunk-light, #f4f4f4)",
                      fontSize: 9,
                      fontWeight: 700,
                      letterSpacing: 0.4,
                    }}
                  >
                    {documentBadge(attachment.name)}
                  </span>
                  <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{attachment.name}</span>
                    <span style={{ fontSize: 10, color: "var(--openui-text-neutral-secondary, #666)" }}>
                      {attachment.pages ? `${attachment.pages} page${attachment.pages === 1 ? "" : "s"}` : `${Math.round(attachment.text.length / 1000)}k chars`}
                    </span>
                  </span>
                </div>
              )}
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}
                style={{
                  position: "absolute",
                  top: -6,
                  right: -6,
                  width: 20,
                  height: 20,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px solid var(--openui-foreground, #fff)",
                  borderRadius: 9999,
                  background: "var(--openui-inverted-background, #111)",
                  color: "var(--openui-foreground, #fff)",
                  cursor: "pointer",
                }}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className={boxClass}>
        <textarea
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(event) => {
            if (event.clipboardData.files.length > 0) {
              event.preventDefault();
              void addFiles(event.clipboardData.files);
            }
          }}
          className={inputClass}
          placeholder={placeholder}
          rows={1}
          aria-label={placeholder}
        />
        <div className={actionClass} style={{ gap: 4 }}>
          <IconButton
            type="button"
            variant="tertiary"
            size="small"
            icon={<Paperclip size="1em" />}
            aria-label="Attach files"
            title={`Attach up to ${MAX_ATTACHMENTS} images or text files`}
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          />
          <IconButton
            onClick={isRunning ? cancelMessage : handleSubmit}
            disabled={!isRunning && !canSend}
            aria-label={isRunning ? "Cancel message" : "Send message"}
            icon={isRunning ? <Square size="1em" fill="currentColor" /> : <ArrowUp size="1em" />}
            size="small"
            variant="primary"
            className={submitClass}
          />
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={filePickerAccept}
          hidden
          onChange={(event) => {
            const files = event.target.files;
            if (files) void addFiles(files);
            event.target.value = "";
          }}
        />
      </div>

      {error && (
        <div role="alert" style={{ fontSize: 12, lineHeight: 1.4, color: "var(--openui-text-danger-primary, #b42318)" }}>
          {error}
        </div>
      )}
      {busy && (
        <div aria-live="polite" style={{ fontSize: 12, color: "var(--openui-text-neutral-secondary, #666)" }}>
          Reading files…
        </div>
      )}
    </div>
  );
}

function documentBadge(name: string) {
  const extension = name.split(".").pop()?.toUpperCase() ?? "FILE";
  return extension.length > 4 ? extension.slice(0, 4) : extension;
}
