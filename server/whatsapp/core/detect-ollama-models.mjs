

export async function detectOllamaModels(ollamaUrl, fetchImpl) {
  try {
    const res = await fetchImpl(`${String(ollamaUrl).replace(/\/$/, '')}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return { ollamaOnline: false, availableModels: [] };
    const data = await res.json().catch(() => ({}));
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => String(m?.name || '')).filter(Boolean)
      : [];
    return { ollamaOnline: true, availableModels: models };
  } catch {
    return { ollamaOnline: false, availableModels: [] };
  }
}
