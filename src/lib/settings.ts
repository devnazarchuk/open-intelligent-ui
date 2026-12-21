export type LLMProvider = "thesys" | "openrouter" | "gemini" | "ollama" | "custom";

export interface AppSettings {
  provider: LLMProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
  reasoningEffort: "low" | "medium" | "high" | "default";
}

export const SETTINGS_KEY = "chat-ui-settings";

export const DEFAULT_SETTINGS: AppSettings = {
  provider: "thesys",
  apiKey: "",
  baseUrl: "https://api.thesys.dev/v1/embed",
  model: "openai/gpt-6.1-sol",
  reasoningEffort: "low",
};

export const PROVIDER_DEFAULTS: Record<LLMProvider, Pick<AppSettings, "baseUrl" | "model">> = {
  thesys: { baseUrl: "https://api.thesys.dev/v1/embed", model: "openai/gpt-6.1-sol" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-6.1-sol" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.5-flash" },
  ollama: { baseUrl: "http://localhost:11434/v1", model: "qwen3.8:27b" },
  custom: { baseUrl: "", model: "" },
};

export function loadSettings(): AppSettings {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function clearSettings() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SETTINGS_KEY);
}

export function settingsToConfig(settings: AppSettings) {
  const isCloud = settings.provider === "thesys";
  return {
    mode: isCloud ? "cloud" : "direct",
    apiKey: settings.apiKey || undefined,
    baseUrl: settings.baseUrl || undefined,
    model: settings.model || undefined,
    reasoningEffort: settings.reasoningEffort,
    provider: settings.provider,
  };
}
