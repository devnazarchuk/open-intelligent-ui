"use client";

import { WelcomeGlow, useThread, type ConversationStarterProps } from "@openuidev/react-ui";
import type { ReactNode } from "react";
import { AttachmentComposer } from "./attachment-composer";

type WelcomeWithAttachmentsProps = {
  title?: string;
  description?: string;
  image?: ReactNode;
  starters: ConversationStarterProps[];
};

/**
 * A copy of the built-in welcome layout whose composer accepts attachments.
 * Rendering it as `AgentInterface.Welcome` children keeps the entrance
 * animation and the layout classes; only the composer differs.
 */
export function WelcomeWithAttachments({ title, description, image, starters }: WelcomeWithAttachmentsProps) {
  return (
    <>
      <div className="openui-agent-welcome-screen__header">
        {image && <div className="openui-agent-welcome-screen__image-container">{image}</div>}
        {(title || description) && (
          <div className="openui-agent-welcome-screen__content">
            {title && <h2 className="openui-agent-welcome-screen__title">{title}</h2>}
            {description && <p className="openui-agent-welcome-screen__description">{description}</p>}
          </div>
        )}
      </div>

      <div className="openui-agent-welcome-screen__composer-starters-container">
        <div className="openui-agent-welcome-screen__desktop-composer">
          <WelcomeGlow>
            <AttachmentComposer variant="welcome" />
          </WelcomeGlow>
        </div>

        {starters.length > 0 && (
          <div className="openui-agent-welcome-screen__desktop-starters">
            <StarterCards starters={starters} />
          </div>
        )}
      </div>
    </>
  );
}

function StarterCards({ starters }: { starters: ConversationStarterProps[] }) {
  const processMessage = useThread((state) => state.processMessage);
  const isRunning = useThread((state) => state.isRunning);

  return (
    <div className="openui-agent-conversation-starter openui-agent-conversation-starter--card">
      {starters.map((starter, index) => (
        <button
          key={`${starter.displayText}-${index}`}
          type="button"
          className="openui-agent-conversation-starter-item-card"
          disabled={isRunning}
          onClick={() => {
            if (!isRunning) void processMessage({ role: "user", content: starter.prompt });
          }}
        >
          {starter.icon !== undefined && (
            <span className="openui-agent-conversation-starter-item-card__icon" aria-hidden="true">
              {starter.icon}
            </span>
          )}
          <span className="openui-agent-conversation-starter-item-card__text">{starter.displayText}</span>
        </button>
      ))}
    </div>
  );
}
