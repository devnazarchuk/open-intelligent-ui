// AG-UI keeps a document attachment as one `document` part so the chat can
// render a compact, editable file card. The model never sees that part: before
// sending, turn it into a text part with a small header, which every provider
// accepts. Images already have their own binary handling in the base format.

import { openAIConversationMessageFormat, type Message, type MessageFormat } from "@openuidev/react-ui";

type DocumentPart = {
  type?: string;
  name?: unknown;
  mimeType?: unknown;
  text?: unknown;
};

/** Replace each document part on a user message with the text it carries. */
export function expandDocuments(messages: Message[]): Message[] {
  return messages.map((message) => {
    if (typeof message.content === "string" || !Array.isArray(message.content)) return message;

    const content = message.content.map((part) => {
      const candidate = part as unknown as DocumentPart;
      if (candidate?.type !== "document" || typeof candidate.text !== "string") return part;
      const name = typeof candidate.name === "string" && candidate.name ? candidate.name : "document";
      const mimeType = typeof candidate.mimeType === "string" && candidate.mimeType ? ` (${candidate.mimeType})` : "";
      return {
        type: "text",
        text: `Attached file "${name}"${mimeType}:\n\n${candidate.text}`,
      } as (typeof message.content)[number];
    });

    return { ...message, content } as Message;
  });
}

export const attachmentMessageFormat: MessageFormat = {
  toApi: (messages) => openAIConversationMessageFormat.toApi(expandDocuments(messages)),
  fromApi: (data) => openAIConversationMessageFormat.fromApi(data),
};
