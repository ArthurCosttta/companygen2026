import path from 'node:path';
import { getCreditBalance } from '../access-and-checkout.mjs';
import { DEFAULT_SOFIA_BRAIN } from './brain-defaults.mjs';
import { normalizeBrainConfig } from './normalize-brain.mjs';
import { serializeForDir } from './serialize-dir.mjs';

export async function handleBrainRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { user, directory, readJson, send, ApiError, readJsonFile, atomicWriteJson, ollamaUrl, fetchImpl, detectOllamaModels, getGlmConfig, syncBrainDocsToContextDir } = ctx;
  const brainPath = path.join(directory, 'sofia_brain.json');
  const configPath = path.join(directory, 'configuracoes.json');

  // 3. GET / PUT / POST /api/whatsapp/ai/brain (alias /api/whatsapp/ai/config)
  if (pathname === '/api/whatsapp/ai/brain') {
    if (req.method === 'GET') {
      const [brainRaw, ollamaInfo, creditBalance] = await Promise.all([
        readJsonFile(brainPath, DEFAULT_SOFIA_BRAIN),
        detectOllamaModels(ollamaUrl, fetchImpl),
        getCreditBalance({ user, bearer: user?.bearer, directory, readJsonFile }).catch(() => 0),
      ]);
      const normalizedBrain = normalizeBrainConfig(brainRaw);
      const glmCfg = getGlmConfig({ allowDotEnvFallback: true });
      send(res, 200, {
        ok: true,
        brain: normalizedBrain,
        ollamaOnline: ollamaInfo.ollamaOnline,
        availableModels: ollamaInfo.availableModels,
        cloudAiAvailable: Boolean(glmCfg.apiKey && glmCfg.endpointUrl),
        creditBalance,
        safeTestMode: normalizedBrain.safeTestMode,
        safeTestPhone: normalizedBrain.safeTestPhone,
      });
      return true;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      const body = await readJson(req, 512 * 1024);
      const nextRaw = body?.brain && typeof body.brain === 'object' ? body.brain : body;
      const saved = await serializeForDir(directory, async () => {
        const currentBrain = normalizeBrainConfig(await readJsonFile(brainPath, DEFAULT_SOFIA_BRAIN));
        const normalized = normalizeBrainConfig({
          ...currentBrain,
          ...nextRaw,
          updatedAt: new Date().toISOString(),
        });
        await atomicWriteJson(brainPath, normalized);
        await syncBrainDocsToContextDir(directory, normalized.ragDocuments).catch(() => {});

        const currentConfig = await readJsonFile(configPath, {});
        const nextConfig = {
          ...currentConfig,
          iaAtiva: normalized.enabled,
          botManualmentePausado: normalized.enabled === false ? true : false,
          botAtivo:
            normalized.enabled && normalized.autoReplyWhenConnected
              ? true
              : normalized.enabled === false
                ? false
                : currentConfig.botAtivo !== false,
        };
        await atomicWriteJson(configPath, nextConfig);
        return normalized;
      });

      send(res, 200, { ok: true, brain: saved });
      return true;
    }

    throw new ApiError(405, 'Método indisponível.');
  }
  return false;
}
