import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callGlmCompletion } from '../server/lib/store-pipeline.mjs';
import { getActivePrompt } from '../server/lib/prompt-registry.mjs';
import { parseStrictJsonFromLlm } from '../shared/store-brief/store-brief-schema.mjs';
import { parseOrRepairBriefQuestionsJson } from '../shared/formula-ir/brief-questions.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(repo, 'scratch', 'real-flow-atelier');
const sourcePath = 'C:/Users/arthur/.codex/attachments/9ed33771-1906-4813-8158-5ea863589bf3/Texto colado.txt';
const source = await readFile(sourcePath, 'utf8');
const section = source.slice(source.indexOf('{'), source.indexOf('SEÇÃO 2'));
const firstJson = section.slice(0, section.lastIndexOf('}') + 1);
const example = JSON.parse(firstJson);
const payload = {
  businessModel: 'produtos',
  brand: { name: example.empresa.nome, segment: example.empresa.segmento },
  catalogOverview: { totalActiveSkus: example.catalogo.length, priceRange: 'R$ 189,00 a R$ 299,00', hasConsultOnlyItems: false },
  storeAddress: example.empresa.endereco,
  hasStorefrontPhoto: Boolean(example.empresa.heroPhotoUrl),
  productsText: example.catalogo.map((item) => `${item.nome} | R$ ${(item.precoCentavos / 100).toFixed(2).replace('.', ',')} | ${(item.tamanhos || []).join(', ')}`).join('\n'),
  businessGoal: 'Apresentar a coleção de linho e facilitar a malinha em casa pelo WhatsApp.',
  campaignTheme: 'evergreen',
  catalogSample: example.catalogo.map((item) => ({ sku: item.sku, name: item.nome, priceBRL: `R$ ${(item.precoCentavos / 100).toFixed(2).replace('.', ',')}`, variation: (item.tamanhos || []).join(', '), description: item.descricao })),
};
await mkdir(artifactDir, { recursive: true });
await writeFile(path.join(artifactDir, 'source-section1.json'), JSON.stringify(example, null, 2));
const result = await callGlmCompletion({
  systemPrompt: getActivePrompt('desktop_onboarding_perguntas'),
  stage: 'onboarding',
  userId: 'real-flow-atelier',
  userContent: `Dossiê completo do negócio: ${JSON.stringify(payload)}. Responda EXCLUSIVAMENTE o JSON BriefQuestionsJsonSchema com 5 perguntas específicas e opções customizadas (máximo 3 opções por pergunta).`,
  maxTokens: 3000,
  temperature: 0.3,
  timeoutMs: 180_000,
  enableThinking: false,
});
await writeFile(path.join(artifactDir, 'questions-raw.txt'), result.content);
const parsed = parseStrictJsonFromLlm(result.content);
const checked = parseOrRepairBriefQuestionsJson(parsed);
if (checked.usedFallback || checked.data.questions.length !== 5) throw new Error('As perguntas não passaram na validação; geração interrompida.');
await writeFile(path.join(artifactDir, 'questions.json'), JSON.stringify(checked.data, null, 2));
await writeFile(path.join(artifactDir, 'questions-metrics.json'), JSON.stringify({ model: result.model, provider: result.provider, usage: result.usage, elapsedMs: result.elapsedMs }, null, 2));
console.log(JSON.stringify({ ok: true, model: result.model, usage: result.usage, questions: checked.data.questions.map(({ id, type, title, options }) => ({ id, type, title, options })) }, null, 2));
