type ModelInfo = { id: string; name: string };

async function listOpenRouterModels(apiKey: string): Promise<ModelInfo[]> {
  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) throw new Error(`OpenRouter models: HTTP ${res.status}`);
  const data = (await res.json()) as { data?: Array<{ id?: string; name?: string }> };
  return (data.data ?? [])
    .filter((m) => m.id)
    .map((m) => ({ id: String(m.id), name: String(m.name ?? m.id) }));
}

async function listGeminiModels(apiKey: string): Promise<ModelInfo[]> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
  if (!res.ok) throw new Error(`Gemini models: HTTP ${res.status}`);
  const data = (await res.json()) as { models?: Array<{ name?: string }> };
  return (data.models ?? [])
    .map((m) => String(m.name ?? "").replace(/^models\//, ""))
    .filter(Boolean)
    .map((id) => ({ id, name: id }));
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const provider = url.searchParams.get("provider");
  const apiKey = url.searchParams.get("apiKey");

  if (!provider || !apiKey) {
    return Response.json({ error: "provider and apiKey are required" }, { status: 400 });
  }

  try {
    const models =
      provider === "openrouter"
        ? await listOpenRouterModels(apiKey)
        : provider === "gemini"
          ? await listGeminiModels(apiKey)
          : null;

    if (!models) return Response.json({ error: `Unknown provider: ${provider}` }, { status: 400 });
    return Response.json(models);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load models.";
    return Response.json({ error: message }, { status: 502 });
  }
}
