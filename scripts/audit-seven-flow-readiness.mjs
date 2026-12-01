import { readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPersonalizedBriefQuestions } from '../shared/formula-ir/brief-questions.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.join(repo, 'scratch', 'thirteen-new-profiles');
const workspace = path.join(os.homedir(), '.companygen', 'workspaces');
const assignments = JSON.parse(await readFile(path.join(root, 'code-assignment.json'), 'utf8')).assignments;
const allCodes = JSON.parse(await readFile(path.join(workspace, '_shared_access_codes.json'), 'utf8'));
const exists = async (filename) => Boolean(await stat(filename).catch(() => null));
const results = [];
for (const { code, profileId } of assignments) {
  const row = allCodes.find((entry) => entry.code === code);
  const dir = path.join(root, profileId);
  const [profile, products, messages, audios, images] = await Promise.all(['perfil.json','produtos.json','mensagens.json','audios.json','imagens.json'].map(async (name) => JSON.parse(await readFile(path.join(dir, name), 'utf8'))));
  const questionFile = path.join(dir, 'perguntas-geradas.json');
  const questionRun = await exists(questionFile) ? JSON.parse(await readFile(questionFile, 'utf8')) : null;
  const questionQuality = questionRun?.questions?.questions ? inspectPersonalizedBriefQuestions(questionRun.questions, products) : null;
  const realPhotos = products.filter((item) => /^https?:\/\//.test(String(item.fotoRealUrl || '')) && item.fotoOrigem).length;
  const isService = /Advocacia|Climatização|Locação/.test(profile.nicho);
  const issues = [];
  if (!row || row.status !== 'active' || row.credits !== 300) issues.push('Código inativo ou saldo diferente de 300.');
  if (products.length !== profile.totalProdutos) issues.push('Contagem de catálogo divergente.');
  if (messages.length !== 30) issues.push('Faltam cenários de texto.');
  if (audios.filter((audio) => audio.status === 'TRANSCRICAO_OK').length !== 3) issues.push('Faltam transcrições de áudio.');
  if (images.length !== 3 || images.some((image) => image.realProductPhoto !== false)) issues.push('Fixtures de imagem incompletas ou rotuladas incorretamente.');
  if (!questionRun || questionRun.status !== 'passed' || !questionQuality?.ok) issues.push(`Cinco perguntas personalizadas pendentes${questionRun?.error ? `: ${questionRun.error.slice(0, 180)}` : ''}.`);
  if (!isService && realPhotos < Math.ceil(products.length * 0.8)) issues.push(`Fotos reais por SKU: ${realPhotos}/${products.length}; mínimo de 80% para revisão visual.`);
  if (isService) issues.push('Serviço sem prova visual/credencial confirmada; não exige foto para cada linha de serviço.');
  if (profileId === 'farmacia-do-patio' && !products.some((item) => /medicamento|rem[eé]dio/i.test(item.categoria))) issues.push('Farmácia sem medicamentos identificados; corrigir catálogo antes de gerar.');
  issues.push('Logo atual é apenas fixture SVG; falta aprovar identidade visual e proveniência.');
  const result = {
    code, profileId, store: profile.nome, catalogItems: products.length, account: { active: row?.status === 'active', credits: row?.credits, existingGuest: Boolean(row?.guestUserId) },
    checks: { spreadsheet: await exists(path.join(dir, profile.catalogo)), productJson: products.length, textScenarios: messages.length, audioTranscribed: audios.filter((audio) => audio.status === 'TRANSCRICAO_OK').length, imageFixtures: images.length, realProductPhotos: realPhotos, personalizedQuestions: Boolean(questionQuality?.ok), finalHtml: await exists(path.join(dir, 'vitrine.html')) },
    status: issues.length ? 'blocked_before_publication' : 'ready', issues,
  };
  results.push(result);
}
const report = { generatedAt: new Date().toISOString(), networkCalls: 0, accountsModified: 0, promptCalls: 0, results };
const out = path.join(root, 'seven-code-readiness.json');
await writeFile(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ report: out, codes: results.length, active300: results.filter((item) => item.account.active && item.account.credits === 300).length, ready: results.filter((item) => item.status === 'ready').length, photos: results.reduce((n, item) => n + item.checks.realProductPhotos, 0), audioTranscribed: results.reduce((n, item) => n + item.checks.audioTranscribed, 0), blocked: results.map((item) => ({ code: item.code, store: item.store, issues: item.issues.length })) }, null, 2));
