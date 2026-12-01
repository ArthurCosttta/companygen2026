// One provider prevents a saved setting from silently routing generation elsewhere.
function deepseek() {
  return {
    id: 'deepseek', name: 'DeepSeek (API oficial)', kind: 'openai',
    baseUrl: String(process.env.DEEPSEEK_ENDPOINT_URL || 'https://api.deepseek.com'),
    defaultModel: String(process.env.DEEPSEEK_MODEL || 'deepseek-chat'),
    configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()), capabilities: ['text', 'vision'],
  };
}

export function listAiProviders() { return [deepseek()]; }

export function resolveAiProvider(id) {
  const key = String(id || '').toLowerCase();
  if (key !== 'deepseek') throw new Error(`Provedor de IA não permitido: ${key || '(vazio)'}. Configure deepseek.`);
  const selected = deepseek();
  let endpoint;
  try { endpoint = new URL(selected.baseUrl); } catch { throw new Error('Endpoint DeepSeek inválido.'); }
  if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'api.deepseek.com') {
    throw new Error('O endpoint de IA deve ser a API oficial https://api.deepseek.com.');
  }
  return { ...selected, apiKey: String(process.env.DEEPSEEK_API_KEY || '') };
}

export function addAiProvider() {
  throw new Error('Somente a API oficial DeepSeek está habilitada neste projeto.');
}

export async function probeAiProvider({ providerId, model }, fetchImpl = globalThis.fetch) {
  const selected = resolveAiProvider(providerId || 'deepseek');
  if (!selected.configured) throw new Error('DEEPSEEK_API_KEY ausente.');
  const base = selected.baseUrl.replace(/\/+$/, '');
  const target = new URL(/\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`);
  if (target.protocol !== 'https:' || target.hostname !== 'api.deepseek.com') throw new Error('Use o endpoint oficial https://api.deepseek.com.');
  const chosenModel = String(model || selected.defaultModel).trim();
  const startedAt = Date.now();
  const response = await fetchImpl(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${selected.apiKey}` },
    body: JSON.stringify({ model: chosenModel, stream: false, max_tokens: 4, messages: [{ role: 'user', content: 'Responda OK.' }] }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`DeepSeek respondeu HTTP ${response.status}: ${(await response.text()).slice(0, 160)}`);
  const payload = await response.json();
  if (!String(payload?.choices?.[0]?.message?.content || '').trim()) throw new Error('DeepSeek não devolveu texto no formato esperado.');
  return { ok: true, model: chosenModel, elapsedMs: Date.now() - startedAt };
}
