import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.CG_LLM_PROVIDER_ONBOARDING = 'ollama';
process.env.CG_LLM_MODEL_ONBOARDING = process.env.CG_LAB_LOCAL_MODEL || 'gemma3:4b';
process.env.CG_LOCAL_CPU_ONLY = '1';
const { callGlmCompletion } = await import('../server/lib/store-pipeline.mjs');
const { getActivePrompt, getActivePromptDescriptor } = await import('../server/lib/prompt-registry.mjs');
const { BriefQuestionsJsonSchema, inspectPersonalizedBriefQuestions } = await import('../shared/formula-ir/brief-questions.mjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const id = process.argv[2] || 'verde-de-janela';
const dir = path.join(root, id);
const profile = JSON.parse(await readFile(path.join(dir, 'perfil.json'), 'utf8'));
const products = JSON.parse(await readFile(path.join(dir, 'produtos.json'), 'utf8'));
const categoryNames = [...new Set(products.map((p) => p.categoria))];
const sample = categoryNames.map((category) => products.find((p) => p.categoria === category)).filter(Boolean).slice(0, 20);
const input = {
  businessModel: /Advocacia|Climatiza|Locação/.test(profile.nicho) ? 'servicos' : 'produtos',
  brand: { name: profile.nome, segment: profile.nicho },
  catalogOverview: { totalActiveSkus: products.length, catalogoCompletoConfirmado: true, missingPhotosCount: products.length, categories: categoryNames },
  businessGoal: profile.objetivo,
  catalogSample: sample.map((p) => ({ sku: p.sku, name: p.nome, category: p.categoria, priceBRL: p.precoCentavos == null ? 'Sob consulta' : `R$ ${(p.precoCentavos / 100).toFixed(2)}`, hasProductPhoto: false })),
  catalogAnchorsForQuestions2And3: sample.slice(0, 4).map((p) => p.nome),
};
const descriptor = getActivePromptDescriptor('desktop_onboarding_perguntas');
const startedAt = Date.now();
let rawModelOutput = '';
try {
  const out = await callGlmCompletion({ systemPrompt: getActivePrompt('desktop_onboarding_perguntas'), stage: 'onboarding', userContent: `Dossiê completo do negócio: ${JSON.stringify(input)}. Cite um item de catalogAnchorsForQuestions2And3 na pergunta 2 e outro item dessa lista na pergunta 3. Retorne exclusivamente o JSON de cinco perguntas.`, maxTokens: 4000, temperature: 0.3, timeoutMs: 300_000, enableThinking: false });
  rawModelOutput = out.content;
  const raw = out.content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = BriefQuestionsJsonSchema.parse(JSON.parse(raw));
  const quality = inspectPersonalizedBriefQuestions(parsed, products);
  if (!quality.ok) throw new Error(quality.issues.join(' '));
  const result = { status: 'passed', provider: out.provider, model: out.model, promptId: descriptor.id, promptHash: descriptor.hash, input, questions: parsed, usage: out.usage || null, elapsedMs: Date.now() - startedAt };
  await writeFile(path.join(dir, 'perguntas-geradas.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ id, status: result.status, model: result.model, questions: parsed.questions.map((q) => q.title), elapsedMs: result.elapsedMs }));
} catch (error) {
  const result = { status: 'failed', promptId: descriptor.id, promptHash: descriptor.hash, input, rawModelOutput, error: String(error?.message || error), elapsedMs: Date.now() - startedAt };
  await writeFile(path.join(dir, 'perguntas-geradas.json'), JSON.stringify(result, null, 2));
  console.error(JSON.stringify({ id, status: result.status, error: result.error, elapsedMs: result.elapsedMs }));
  process.exitCode = 1;
}
