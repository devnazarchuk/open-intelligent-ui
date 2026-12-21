"use client";
import "@/lib/devtools";
import "@openuidev/react-ui/styles/index.css";

import { AgentInterface, fetchLLM, openAIResponsesAdapter } from "@openuidev/react-ui";
import type { ActionEvent } from "@openuidev/react-lang";
import { ChartColumn, ChefHat, Dog, Drum, Hammer, MapPinned, Moon, Plane, Settings, Sun, UtensilsCrossed } from "lucide-react";
import { runLibraryAction } from "@/lib/actions";
import { withBase } from "@/lib/base-path";
import { localChatStorage, SaveMessages } from "@/lib/chat-storage";
import { attachmentMessageFormat } from "@/lib/chat/message-format";
import { loadSettings, settingsToConfig } from "@/lib/settings";
import { webUrl } from "@/lib/components/style";
import { useThemeMode } from "@/lib/components/theme-mode";
import { library } from "@/lib/library";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import { AttachmentComposer } from "@/components/chat/attachment-composer";
import { AttachmentUserMessage } from "@/components/chat/attachment-user-message";
import { WelcomeWithAttachments } from "@/components/chat/welcome-with-attachments";

// The chat opens @OpenUrl with a plain window.open of whatever URL the model wrote, and on
// openui.com this page shares its origin with the rest of the site. So only http(s) URLs open,
// in a new tab without an opener; a javascript: or data: URL does nothing.
if (typeof window !== "undefined") {
  const open = window.open.bind(window);
  window.open = (url?: string | URL) => {
    const safe = webUrl(String(url ?? ""));
    return safe ? open(safe, "_blank", "noopener,noreferrer") : null;
  };
}

// The examples OpenUI uses across its marketing: the homepage showcase (KALLAX, Kyoto),
// the README video (San Francisco) and the Intelligent UI blog posts (the rest).
const starters = [
  { displayText: "Build an IKEA KALLAX", prompt: "I just bought an IKEA KALLAX. Can you walk me through building it?", icon: <Hammer size={16} /> },
  { displayText: "Plan a day in San Francisco", prompt: "I'm in San Francisco for a day, plan a sightseeing route for me", icon: <MapPinned size={16} /> },
  { displayText: "Visit Kyoto in November", prompt: "Plan a slow four-day trip to Kyoto in November, with temples, gardens and a map", icon: <Plane size={16} /> },
  { displayText: "Plan a dinner menu", prompt: "Plan a dinner menu for friends, with a shopping list that scales with the number of guests", icon: <UtensilsCrossed size={16} /> },
  { displayText: "Cook a slow-roasted lamb", prompt: "Walk me through a slow-roasted lamb shoulder with potatoes and herbs", icon: <ChefHat size={16} /> },
  { displayText: "Design a dog vest", prompt: "Make a moodboard for a dog vest, with material options and colour choices", icon: <Dog size={16} /> },
  { displayText: "Build a sales dashboard", prompt: "Build an analytics dashboard over demo sales data, with a chart and a what-if scenario slider", icon: <ChartColumn size={16} /> },
  { displayText: "Jam in a drum lab", prompt: "Make a drum lab I can play: a 16-step sequencer with tempo, swing and a few performance pads", icon: <Drum size={16} /> },
];

const llm = fetchLLM({
  url: withBase("/api/chat"),
  streamAdapter: openAIResponsesAdapter(),
  messageFormat: attachmentMessageFormat,
  fetch: async (input, init) => {
    const settings = loadSettings();
    const config = settingsToConfig(settings);
    let body: Record<string, unknown> = {};
    if (init?.body) {
      try {
        body = JSON.parse(String(init.body)) as Record<string, unknown>;
      } catch {
        body = {};
      }
    }
    body.config = config;
    return fetch(input, { ...init, body: JSON.stringify(body) });
  },
});

// Threads and messages persist in localStorage (created once, on the client).
const storage = typeof window === "undefined" ? undefined : localChatStorage();

// The chat sends @ToAssistant and opens @OpenUrl itself; every other action,
// such as the library's @CopyToClipboard, reaches onAction.
function onAction(event: ActionEvent) {
  void runLibraryAction(event);
}

export default function Home() {
  const { mode, setPreference } = useThemeMode();

  // The library reads its mode from its own ThemeProvider, not from AgentInterface's theme.
  return (
    <ThemeProvider mode={mode}>
      <div className="chat-shell">
        <AgentInterface
          llm={llm}
          storage={storage}
          componentLibrary={library}
          onAction={onAction}
          agentName="OpenUI"
          logoUrl={withBase("/shiro-face.svg")}
          theme={{ mode }}
          starters={starters}
          components={{ UserMessage: AttachmentUserMessage }}
        >
          <AgentInterface.ThreadHeader showChatTitle={false} />
          <AgentInterface.SidebarFooter>
            <AgentInterface.SidebarItem
              icon={mode === "dark" ? <Sun size="1em" /> : <Moon size="1em" />}
              onClick={() => setPreference(mode === "dark" ? "light" : "dark")}
            >
              {mode === "dark" ? "Light theme" : "Dark theme"}
            </AgentInterface.SidebarItem>
            <AgentInterface.SidebarItem icon={<Settings size="1em" />} onClick={() => (window.location.href = withBase("/settings"))}>
              Settings
            </AgentInterface.SidebarItem>
          </AgentInterface.SidebarFooter>
          <AgentInterface.Welcome className="openui-agent-welcome-screen--with-composer" glowAnimation>
            <WelcomeWithAttachments
              image={<img src={withBase("/shiro-woodworker.svg")} alt="" className="welcome-mascot" />}
              title="What can I help with?"
              starters={starters}
            />
          </AgentInterface.Welcome>
          <AgentInterface.Composer>
            <AttachmentComposer variant="thread" />
          </AgentInterface.Composer>
          <SaveMessages />
        </AgentInterface>
      </div>
    </ThemeProvider>
  );
}
