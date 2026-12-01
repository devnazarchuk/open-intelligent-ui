"use client";

import React, { useEffect, useState } from "react";
import { withBase } from "@/lib/base-path";
import {
  AppSettings,
  LLMProvider,
  PROVIDER_DEFAULTS,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  clearSettings,
} from "@/lib/settings";

const PROVIDERS: { id: LLMProvider; name: string; description: string }[] = [
  { id: "thesys", name: "OpenUI Gateway (Thesys)", description: "Хмара OpenUI, найкраща якість OpenUI Lang" },
  { id: "openrouter", name: "OpenRouter", description: "Будь-яка модель через OpenRouter" },
  { id: "gemini", name: "Google Gemini", description: "Gemini API (OpenAI-сумісний endpoint)" },
  { id: "ollama", name: "Ollama", description: "Локальна модель" },
  { id: "custom", name: "Custom OpenAI-compatible", description: "Свій endpoint" },
];

const cardStyle: React.CSSProperties = {
  background: "var(--openui-background, #fff)",
  color: "var(--openui-foreground, #111)",
  border: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
  borderRadius: 12,
  padding: 24,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  borderRadius: 8,
  border: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
  background: "var(--openui-background, #fff)",
  color: "var(--openui-foreground, #111)",
  padding: "8px 12px",
  fontSize: 14,
};

const buttonStyle: React.CSSProperties = {
  borderRadius: 8,
  border: "1px solid var(--openui-border-default, rgba(0,0,0,0.12))",
  background: "var(--openui-background, #fff)",
  color: "var(--openui-foreground, #111)",
  padding: "8px 14px",
  fontSize: 14,
  cursor: "pointer",
};

const primaryButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "var(--openui-border-interactive-selected, #111)",
  color: "var(--openui-inverted-background, #fff)",
  border: "1px solid var(--openui-border-interactive-selected, #111)",
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      setError("Завантаження моделей підтримується для OpenRouter і Gemini.");
      return;
    }
    if (!settings.apiKey) {
      setError("Введіть API key.");
      return;
    }
    setLoadingModels(true);
    setError(null);
    try {
      const res = await fetch(
        withBase(`/api/models?provider=${settings.provider}&apiKey=${encodeURIComponent(settings.apiKey)}`),
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "Не вдалося завантажити моделі");
      const list = Array.isArray(data) ? data.map((m: any) => ({ id: m.id, name: m.name ?? m.id })) : [];
      setModels(list);
      if (list.length && !list.find((m) => m.id === settings.model)) {
        update({ model: list[0].id });
      }
      setMessage(`Завантажено ${list.length} моделей.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSave = () => {
    saveSettings(settings);
    setMessage("Налаштування збережено. Поверніться на головну сторінку.");
    setError(null);
  };

  const handleReset = () => {
    clearSettings();
    setSettings(loadSettings());
    setModels([]);
    setMessage("Скинуто до значень за замовчуванням / .env.");
    setError(null);
  };

  return (
    <div style={{ minHeight: "100vh", background: "var(--openui-background, #f7f7f7)", color: "var(--openui-foreground, #111)" }}>
      <div style={{ maxWidth: 720, margin: "0 auto", padding: "32px 16px" }}>
        <div style={{ marginBottom: 24, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h1 style={{ fontSize: 24, fontWeight: 600, margin: 0 }}>Налаштування моделі</h1>
          <a href={withBase("/")} style={{ color: "var(--openui-border-info-emphasis, #2563eb)", textDecoration: "none", fontSize: 14 }}>
            ← На головну
          </a>
        </div>

        <div style={cardStyle}>
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Провайдер</div>
            <div style={{ display: "grid", gap: 8 }}>
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => handleProviderChange(p.id)}
                  style={{
                    ...buttonStyle,
                    textAlign: "left",
                    borderColor: settings.provider === p.id ? "var(--openui-border-interactive-selected, #111)" : "var(--openui-border-default, rgba(0,0,0,0.12))",
                    background: settings.provider === p.id ? "var(--openui-highlight-subtle, rgba(0,0,0,0.04))" : "var(--openui-background, #fff)",
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{p.name}</div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>{p.description}</div>
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>API Key</div>
            <input
              type="password"
              value={settings.apiKey}
              onChange={(e) => update({ apiKey: e.target.value })}
              placeholder={settings.provider === "thesys" ? "THESYS_API_KEY" : "sk-..."}
              style={inputStyle}
            />
            <div style={{ marginTop: 4, fontSize: 12, opacity: 0.65 }}>Зберігається у браузері (localStorage), не в репозиторії.</div>
          </div>

          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Base URL</div>
            <input
              type="text"
              value={settings.baseUrl}
              onChange={(e) => update({ baseUrl: e.target.value })}
              placeholder="https://..."
              style={inputStyle}
            />
          </div>

          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Модель</div>
            {models.length > 0 ? (
              <select
                value={settings.model}
                onChange={(e) => update({ model: e.target.value })}
                style={inputStyle}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={settings.model}
                onChange={(e) => update({ model: e.target.value })}
                placeholder="model id"
                style={inputStyle}
              />
            )}
            {(settings.provider === "openrouter" || settings.provider === "gemini") && (
              <button
                onClick={loadModels}
                disabled={loadingModels}
                style={{ ...buttonStyle, marginTop: 8, opacity: loadingModels ? 0.5 : 1 }}
              >
                {loadingModels ? "Завантаження..." : "Завантажити список моделей"}
              </button>
            )}
          </div>

          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Reasoning effort</div>
            <select
              value={settings.reasoningEffort}
              onChange={(e) => update({ reasoningEffort: e.target.value as AppSettings["reasoningEffort"] })}
              style={inputStyle}
            >
              <option value="low">low (швидше)</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="default">default (без effort)</option>
            </select>
          </div>

          {message && (
            <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, border: "1px solid var(--openui-border-success, #86efac)", background: "var(--openui-success-background, #f0fdf4)", color: "var(--openui-foreground, #111)", fontSize: 14 }}>
              {message}
            </div>
          )}
          {error && (
            <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, border: "1px solid var(--openui-border-danger, #fca5a5)", background: "var(--openui-danger-background, #fef2f2)", color: "var(--openui-foreground, #111)", fontSize: 14 }}>
              {error}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={handleSave} style={primaryButtonStyle}>
              Зберегти
            </button>
            <button onClick={handleReset} style={buttonStyle}>
              Скинути
            </button>
          </div>
        </div>

        <p style={{ marginTop: 16, fontSize: 12, opacity: 0.65 }}>
          Якщо ключі не введені, використовуються значення з <code>.env</code>.
        </p>
      </div>
    </div>
  );
}
