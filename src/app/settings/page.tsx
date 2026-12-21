"use client";

import "@openuidev/react-ui/styles/index.css";

import {
  Button,
  Callout,
  FormControl,
  Hint,
  IconButton,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openuidev/react-ui";
import {
  ArrowLeft,
  Check,
  Cloud,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { withBase } from "@/lib/base-path";
import { useThemeMode } from "@/lib/components/theme-mode";
import {
  AppSettings,
  LLMProvider,
  PROVIDER_DEFAULTS,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  clearSettings,
} from "@/lib/settings";
import "./settings.css";

const PROVIDERS: { id: LLMProvider; name: string; description: string }[] = [
  { id: "thesys", name: "OpenUI Gateway (Thesys)", description: "OpenUI Cloud, best OpenUI Lang quality" },
  { id: "custom", name: "OpenAI-compatible", description: "Your own endpoint" },
  { id: "gemini", name: "Google Gemini", description: "Gemini API (OpenAI-compatible endpoint)" },
  { id: "openrouter", name: "OpenRouter", description: "Any model through OpenRouter" },
  { id: "ollama", name: "Ollama", description: "Local model" },
];

const EFFORTS: { value: AppSettings["reasoningEffort"]; label: string }[] = [
  { value: "low", label: "Low — faster" },
  { value: "medium", label: "Medium — balanced" },
  { value: "high", label: "High — deeper" },
  { value: "default", label: "Default — provider decides" },
];

export default function SettingsPage() {
  // Follow the same Light / Dark choice as the chat.
  useThemeMode();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    setSettings(loadSettings());
  }, []);

  const update = (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    setMessage(null);
    setError(null);
  };

  const handleProviderChange = (provider: LLMProvider) => {
    const defaults = PROVIDER_DEFAULTS[provider];
    setSettings((prev) => ({
      ...prev,
      provider,
      baseUrl: defaults.baseUrl || prev.baseUrl,
      model: defaults.model || prev.model,
    }));
    setModels([]);
    setMessage(null);
    setError(null);
  };

  const loadModels = async () => {
    if (settings.provider !== "openrouter" && settings.provider !== "gemini") {
      setError("Loading models is supported for OpenRouter and Gemini.");
      return;
    }
    if (!settings.apiKey) {
      setError("Enter an API key.");
      return;
    }
    setLoadingModels(true);
    setError(null);
    try {
      const res = await fetch(
        withBase(`/api/models?provider=${settings.provider}&apiKey=${encodeURIComponent(settings.apiKey)}`),
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "Could not load models.");
      const list = Array.isArray(data) ? data.map((m: { id: string; name?: string }) => ({ id: m.id, name: m.name ?? m.id })) : [];
      setModels(list);
      if (list.length && !list.find((m) => m.id === settings.model)) {
        update({ model: list[0].id });
      }
      setMessage(`Loaded ${list.length} model${list.length === 1 ? "" : "s"}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSave = () => {
    saveSettings(settings);
    setMessage("Settings saved. Return to the chat to use them.");
    setError(null);
  };

  const handleReset = () => {
    clearSettings();
    setSettings(loadSettings());
    setModels([]);
    setMessage("Reset to the defaults / .env values.");
    setError(null);
  };

  const provider = PROVIDERS.find((p) => p.id === settings.provider) ?? PROVIDERS[0];
  const canLoadModels = settings.provider === "openrouter" || settings.provider === "gemini";

  return (
    <div className="settings-page">
      <div className="settings-container">
        <header className="settings-header">
          <div className="settings-heading">
            <span className="settings-heading__icon" aria-hidden="true">
              <SlidersHorizontal size={18} />
            </span>
            <div>
              <h1 className="settings-title">Model settings</h1>
              <p className="settings-subtitle">Pick the provider, key and model the chat uses.</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="small"
            iconLeft={<ArrowLeft size={16} />}
            onClick={() => {
              window.location.href = withBase("/");
            }}
          >
            Back to chat
          </Button>
        </header>

        <div className="settings-card">
          <div className="settings-grid">
            <FormControl className="settings-field">
              <Label className="settings-label" htmlFor="settings-provider">
                <Cloud size={14} className="settings-label__icon" />
                Provider
              </Label>
              <Select value={settings.provider} onValueChange={(value) => handleProviderChange(value as LLMProvider)}>
                <SelectTrigger id="settings-provider" className="settings-select-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDERS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Hint>{provider.description}</Hint>
            </FormControl>

            <FormControl className="settings-field">
              <Label className="settings-label" htmlFor="settings-effort">
                <Gauge size={14} className="settings-label__icon" />
                Reasoning effort
              </Label>
              <Select
                value={settings.reasoningEffort}
                onValueChange={(value) => update({ reasoningEffort: value as AppSettings["reasoningEffort"] })}
              >
                <SelectTrigger id="settings-effort" className="settings-select-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EFFORTS.map((effort) => (
                    <SelectItem key={effort.value} value={effort.value}>
                      {effort.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Hint>How long the model may think before it answers.</Hint>
            </FormControl>
          </div>

          <div className="settings-grid">
            <FormControl className="settings-field">
              <Label className="settings-label" htmlFor="settings-api-key">
                <KeyRound size={14} className="settings-label__icon" />
                API key
              </Label>
              <div className="settings-input-affix">
                <Input
                  id="settings-api-key"
                  type={showKey ? "text" : "password"}
                  value={settings.apiKey}
                  onChange={(e) => update({ apiKey: e.target.value })}
                  placeholder={settings.provider === "thesys" ? "thesys_api_key" : "sk-..."}
                  className="settings-input--affix"
                />
                <IconButton
                  type="button"
                  variant="tertiary"
                  size="2-extra-small"
                  className="settings-affix-button"
                  icon={showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  aria-label={showKey ? "Hide API key" : "Show API key"}
                  onClick={() => setShowKey((prev) => !prev)}
                />
              </div>
              <Hint>Stored in this browser, never in the repository.</Hint>
            </FormControl>

            <FormControl className="settings-field">
              <Label className="settings-label" htmlFor="settings-base-url">
                <Link2 size={14} className="settings-label__icon" />
                Base URL
              </Label>
              <Input
                id="settings-base-url"
                type="text"
                value={settings.baseUrl}
                onChange={(e) => update({ baseUrl: e.target.value })}
                placeholder="https://..."
              />
              <Hint>The provider&apos;s OpenAI-compatible endpoint.</Hint>
            </FormControl>
          </div>

          <FormControl className="settings-field">
            <div className="settings-label-row">
              <Label className="settings-label" htmlFor="settings-model">
                <Cpu size={14} className="settings-label__icon" />
                Model
              </Label>
              {canLoadModels && (
                <Button
                  variant="tertiary"
                  size="extra-small"
                  disabled={loadingModels}
                  iconLeft={loadingModels ? <Loader2 size={14} className="settings-spin" /> : <RefreshCw size={14} />}
                  onClick={loadModels}
                >
                  {loadingModels ? "Loading" : "Load list"}
                </Button>
              )}
            </div>
            <div className="settings-control-row">
              {models.length > 0 ? (
                <Select value={settings.model} onValueChange={(value) => update({ model: value })}>
                  <SelectTrigger id="settings-model" className="settings-select-trigger">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {models.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="settings-model"
                  type="text"
                  value={settings.model}
                  onChange={(e) => update({ model: e.target.value })}
                  placeholder="model id"
                />
              )}
            </div>
          </FormControl>

          {message && <Callout variant="success" description={message} />}
          {error && <Callout variant="danger" description={error} />}

          <div className="settings-actions">
            <Button variant="secondary" iconLeft={<RotateCcw size={14} />} onClick={handleReset}>
              Reset
            </Button>
            <Button iconLeft={<Check size={14} />} onClick={handleSave}>
              Save
            </Button>
          </div>
        </div>

        <p className="settings-note">
          If no keys are entered, the values from <code>.env</code> are used.
        </p>
      </div>
    </div>
  );
}
