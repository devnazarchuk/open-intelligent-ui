"use client";

import { IconButton, useLayoutContext, useThread, useThreadList } from "@openuidev/react-ui";
import { ArrowUp, Paperclip, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import {
  MAX_ATTACHMENTS,
  attachmentBadge,
  attachmentsToContent,
  readAttachment,
  unsupportedFileMessage,
  type Attachment,
} from "@/lib/chat/attachments";
import "./chat.css";

type AttachmentComposerProps = {
  variant: "welcome" | "thread";
  placeholder?: string;
};

const filePickerAccept = "image/*,text/*,.md,.markdown,.json,.jsonc,.csv,.tsv,.yaml,.yml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.c,.h,.cpp,.hpp,.cs,.sh,.bash,.zsh,.sql,.log,.ini,.toml,.env,.conf,.cfg,.pdf,.docx,.xlsx,.pptx,.odt,.ods,.odp,.rtf,.epub";

/**
 * The built-in composer is text-only. This one keeps its markup and classes so
 * it looks native, and adds image/text-file attachments. Both the welcome
 * composer and the thread composer use it, so attaching works before and after
 * the first message. Behaviour the library adds to that markup — autofocus,
 * click-to-focus, IME-safe Enter and the overflow mask — is mirrored here.
 */
export function AttachmentComposer({ variant, placeholder = "Ask anything..." }: AttachmentComposerProps) {
  const welcome = variant === "welcome";
  const processMessage = useThread((state) => state.processMessage);
  const cancelMessage = useThread((state) => state.cancelMessage);
  const isRunning = useThread((state) => state.isRunning);
  const isLoadingMessages = useThread((state) => state.isLoadingMessages);
  const selectedThreadId = useThreadList((state) => state.selectedThreadId);
  const { layout } = useLayoutContext();

  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [overflowTop, setOverflowTop] = useState(false);
  const [overflowBottom, setOverflowBottom] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const boxClass = welcome ? "openui-agent-desktop-welcome-composer" : "openui-agent-thread-composer__input-wrapper";
  const inputClass = welcome ? "openui-agent-desktop-welcome-composer__input" : "openui-agent-thread-composer__input";
  const actionClass = welcome ? "openui-agent-desktop-welcome-composer__action-bar" : "openui-agent-thread-composer__action-bar";
  const submitClass = welcome
    ? "openui-agent-desktop-welcome-composer__submit-button"
    : "openui-agent-thread-composer__submit-button";

  const canSend = (text.trim().length > 0 || attachments.length > 0) && !isRunning && !isLoadingMessages && !busy;

  // The library composer focuses itself when the thread changes, but not on
  // mobile where it would open the keyboard under the welcome screen.
  useEffect(() => {
    if (layout === "mobile" || isLoadingMessages) return;
    inputRef.current?.focus();
  }, [layout, isLoadingMessages, selectedThreadId]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "0px";
    input.style.height = `${Math.max(input.scrollHeight, 32)}px`;
    if (welcome) return;
    const maxScrollTop = input.scrollHeight - input.clientHeight;
    setOverflowTop(maxScrollTop > 0 && input.scrollTop > 0);
    setOverflowBottom(maxScrollTop > 0 && input.scrollTop < maxScrollTop - 1);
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
    if (event.key !== "Enter" || event.shiftKey) return;
    // Safari and older Chromium report keyCode 229 for a keydown an open IME
    // consumed, sometimes without isComposing (the library checks both).
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    handleSubmit();
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    void addFiles(event.dataTransfer.files);
  }

  return (
    <div
      className={welcome ? "chat-composer-stack" : "openui-agent-thread-composer"}
      data-drafting={text.length > 0 || attachments.length > 0 || undefined}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, a, [role='button']")) return;
        inputRef.current?.focus();
      }}
    >
      {attachments.length > 0 && (
        <div className="chat-attachments">
          {attachments.map((attachment) => (
            <div key={attachment.id} className="chat-attachment">
              {attachment.kind === "image" ? (
                <img
                  src={`data:${attachment.mimeType};base64,${attachment.data}`}
                  alt={attachment.name}
                  title={attachment.name}
                  className="chat-attachment__image"
                />
              ) : (
                <div title={attachment.name} className="chat-attachment__file">
                  <span className="chat-attachment__badge" aria-hidden="true">
                    {attachmentBadge(attachment.name)}
                  </span>
                  <span className="chat-attachment__text">
                    <span className="chat-attachment__name">{attachment.name}</span>
                    <span className="chat-attachment__meta">
                      {attachment.pages ? `${attachment.pages} page${attachment.pages === 1 ? "" : "s"}` : `${Math.round(attachment.text.length / 1000)}k chars`}
                    </span>
                  </span>
                </div>
              )}
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}
                className="chat-attachment__remove"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div
        className={boxClass}
        data-overflow-top={welcome ? undefined : overflowTop || undefined}
        data-overflow-bottom={welcome ? undefined : overflowBottom || undefined}
      >
        <textarea
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          onScroll={() => {
            if (welcome) return;
            const input = inputRef.current;
            if (!input) return;
            const maxScrollTop = input.scrollHeight - input.clientHeight;
            setOverflowTop(maxScrollTop > 0 && input.scrollTop > 0);
            setOverflowBottom(maxScrollTop > 0 && input.scrollTop < maxScrollTop - 1);
          }}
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
        <div className={`${actionClass} chat-composer-actions`}>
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
        <div role="alert" className="chat-composer-error">
          {error}
        </div>
      )}
      {busy && (
        <div aria-live="polite" className="chat-composer-hint">
          Reading files…
        </div>
      )}
    </div>
  );
}
