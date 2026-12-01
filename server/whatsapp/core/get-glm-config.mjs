import { getStageModelConfig } from '../../lib/prompt-registry.mjs';
import { resolveAiProvider } from '../../lib/ai-provider-registry.mjs';
import { DEFAULT_GLM_MODEL } from './default_glm_model.mjs';
import { readDotEnvCached } from './read-dot-env-cached.mjs';

export function getGlmConfig({ allowDotEnvFallback = true, stage = 'sofia_reply' } = {}) {
  const fileEnv = allowDotEnvFallback ? readDotEnvCached() : {};
  const choice = getStageModelConfig(stage);
  const provider = resolveAiProvider(choice.provider);
  const apiKey = String(provider.apiKey || '').trim();
  const rawEndpoint = String(provider.baseUrl || '').trim();
  let endpointUrl = '';
  if (rawEndpoint) {
    const clean = rawEndpoint.replace(/\/+$/, '');
    endpointUrl = /\/chat\/completions$/i.test(clean) ? clean : `${clean}/chat/completions`;
  }
  const model = String(choice.model || DEFAULT_GLM_MODEL).trim() || DEFAULT_GLM_MODEL;
  const visionModel = getStageModelConfig('sofia_vision').model;
  const rawTimeout = Number(process.env.DEEPSEEK_TIMEOUT_MS || fileEnv.DEEPSEEK_TIMEOUT_MS || 9500);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 500 ? Math.min(18000, Math.max(9500, Math.round(rawTimeout))) : 9500;
  return { apiKey, endpointUrl: provider.kind === 'ollama' ? '' : endpointUrl, model, visionModel, timeoutMs, provider: provider.id };
}
