import { getActivePrompt, getStageModelConfig } from '../lib/prompt-registry.mjs';
import { resolveAiProvider } from '../lib/ai-provider-registry.mjs';
import { buildVisionContent } from './build-vision-content.mjs';
import { buildModelContext } from './build-model-context.mjs';
import { summarizeLlmUsage } from '../lib/llm-usage.mjs';

export async function askModel({ messageText, images = [], historyMessages = [], profile = {}, brainConfig = {}, facts, publication,
  threadKey = '', threadMemory, fetchImpl = fetch, timeoutMs = 12000, beforeModel }) {
  if (process.env.CG_DISABLE_EXTERNAL_AI === '1') return { ok: false, reason: 'external_ai_disabled' };
  const stage = images.length ? 'sofia_vision' : 'sofia_reply';
  const choice = getStageModelConfig(stage);
  const provider = resolveAiProvider(choice.provider);
  if (!provider.apiKey || !provider.baseUrl) return { ok: false, reason: 'model_not_configured' };
  const url = /\/chat\/completions\/?$/.test(provider.baseUrl)
    ? provider.baseUrl : `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const context = buildModelContext({ profile, publication, threadKey, threadMemory, brainConfig });
  const system = getActivePrompt('sofia_atendimento');
  const history = historyMessages.slice(-8).map((row) => ({
    role: row.sender === 'sofia' || row.role === 'assistant' ? 'assistant' : 'user',
    content: String(row.text || row.content || '').slice(0, 500),
  }));
  const content = images.length ? buildVisionContent(messageText, images)
    : `${facts?.text ? `Fatos relevantes: ${facts.text}\n` : ''}${String(messageText || '').slice(0, 1200)}`;
  await beforeModel?.();
  try {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.apiKey}` },
      body: JSON.stringify({ model: choice.model, ...(choice.provider === 'deepseek' ? { thinking: { type: 'disabled' } } : {}),
        messages: [{ role: 'system', content: system }, { role: 'system', content: `CONTEXTO PUBLICADO DA LOJA\n${context.storeText}` },
          { role: 'system', content: `SESSÃO DO CLIENTE\n${context.sessionText}` }, ...history,
          { role: 'user', content }],
        max_tokens: 900, temperature: 0.3 }),
      signal: AbortSignal.timeout(Math.min(18000, Math.max(3000, Number(timeoutMs) || 12000))),
    });
    if (!response.ok) return { ok: false, reason: `model_http_${response.status}`, stage };
    const data = await response.json();
    const answer = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!answer) return { ok: false, reason: 'model_empty_reply', stage };
    return { ok: true, text: answer, model: choice.model, provider: choice.provider, stage,
      storeRevision: context.revision, usage: data.usage || null, usageSummary: summarizeLlmUsage(data.usage, choice.provider) };
  } catch (error) {
    return { ok: false, reason: error?.name === 'TimeoutError' ? 'model_timeout' : 'model_request_failed', stage };
  }
}
