import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageWhatsappPack, approveStagedWhatsappMessage, profileWithStoreBriefCatalog } from '../server/stores/whatsapp-campaign-adapter.mjs';
import { classifyAndRespondWithLocalAi, loadCustomQuickReplies } from '../server/whatsapp/core/index.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles/ponte-e-prado');
const [brief, pack, scenarios, audios, images] = await Promise.all([
  readFile(path.join(dir, 'store-brief-interno.json'), 'utf8').then(JSON.parse),
  readFile(path.join(dir, 'whatsapp-pack-interno.json'), 'utf8').then(JSON.parse),
  readFile(path.join(dir, 'mensagens.json'), 'utf8').then(JSON.parse),
  readFile(path.join(dir, 'audios.json'), 'utf8').then(JSON.parse),
  readFile(path.join(dir, 'imagens.json'), 'utf8').then(JSON.parse),
]);
const work = await mkdtemp(path.join(os.tmpdir(), 'cg-ponte-whatsapp-'));
const readJsonFile = async (file, fallback) => readFile(file, 'utf8').then(JSON.parse).catch(() => fallback);
const atomicWriteJson = (file, value) => writeFile(file, JSON.stringify(value, null, 2), 'utf8');
const report = { source: 'fixture_autoral_codex', mode: 'isolated_simulation_no_provider', total: scenarios.length, results: [], audioTranscriptReplies: [], imageReplies: [] };
try {
  await atomicWriteJson(path.join(work, 'storefront-cg1.json'), { rendererMode: 'editorial_html_v18', staleCatalog: false, staleWhatsapp: false, storeBrief: brief });
  const baseProfile = { business: { name: 'Perfil anterior' }, catalog: { products: [{ sku: 'OLD-1', name: 'Item antigo', priceCents: 100 }] }, publishedStore: { publicSlug: 'ponte-prado-preview' } };
  const profile = profileWithStoreBriefCatalog(baseProfile, brief);
  const staged = await stageWhatsappPack({ storeId: 'ponte-prado-pilot', profile: baseProfile, storeBrief: brief, pack, directory: work, readJsonFile, atomicWriteJson });
  const approved = await approveStagedWhatsappMessage({ approveAll: true, directory: work, readJsonFile, atomicWriteJson });
  const templates = await loadCustomQuickReplies(work, readJsonFile);
  report.staged = staged.whatsappDoc.messages.length;
  report.approved = approved.updatedCount;
  report.activeTemplates = templates.length;
  report.catalogSkus = staged.publication.allowedSkus;
  const sequenceHistory = [];
  for (const scenario of scenarios) {
    try {
      const result = await classifyAndRespondWithLocalAi({
        profile, publication: staged.publication, customTemplates: templates,
        customerName: 'Cliente de teste', customerPhone: '5511991000001',
        messageText: scenario.text,
        historyMessages: scenario.scenario === 'sequencia_cinco_mensagens' ? sequenceHistory : [],
        skipGlm: true, skipOllama: true,
      });
      const response = String(result.replyText || '');
      if (scenario.scenario === 'sequencia_cinco_mensagens') {
        const common = { customerPhone: '5511991000001', customerName: 'Cliente de teste', createdAt: new Date().toISOString() };
        sequenceHistory.push({ ...common, sender: 'customer', text: scenario.text }, { ...common, sender: 'assistant', text: response });
      }
      report.results.push({ id: scenario.id, scenario: scenario.scenario, input: scenario.text, expectedSku: scenario.sku || null, modelUsed: result.modelUsed, matchedPack: result.modelUsed === 'quick-reply-trigger', response, empty: !response.trim(), mentionsOldProduct: /OLD-1|Item antigo/i.test(response), inventedPrice: /R\$\s*\d/.test(response), promisesResult: /garantimos|resultado garantido|causa ganha/i.test(response), unansweredPriceAvailability: scenario.scenario === 'preco_estoque' && (!/valor sob consulta|R\$\s*\d/i.test(response) || !/disponibilidade a confirmar|dispon[ií]vel|agenda a confirmar/i.test(response)) });
    } catch (error) {
      report.results.push({ id: scenario.id, error: String(error?.message || error) });
    }
  }
  const audioHistory = [];
  for (const audio of audios) {
    const messageText = `[Áudio do cliente]: "${audio.transcript}"`;
    const result = await classifyAndRespondWithLocalAi({
      profile, publication: staged.publication, customTemplates: templates,
      customerName: 'Cliente de teste', customerPhone: '5511991000002',
      messageText, historyMessages: audioHistory, skipGlm: true, skipOllama: true,
    });
    const response = String(result.replyText || '');
    report.audioTranscriptReplies.push({ id: audio.id, file: audio.file, recordedTranscript: audio.transcript, modelUsed: result.modelUsed, response });
    const common = { customerPhone: '5511991000002', customerName: 'Cliente de teste', createdAt: new Date().toISOString() };
    audioHistory.push({ ...common, sender: 'customer', text: messageText }, { ...common, sender: 'assistant', text: response });
  }
  for (const image of images) {
    const imageBuffer = await readFile(path.join(dir, image.file));
    const result = await classifyAndRespondWithLocalAi({
      profile, publication: staged.publication, customTemplates: templates,
      customerName: 'Cliente de teste', customerPhone: '5511991000003',
      messageText: 'Enviei uma imagem. Vocês têm exatamente o item da foto?',
      imageBase64: `data:image/png;base64,${imageBuffer.toString('base64')}`,
      skipGlm: true, skipOllama: true,
    });
    const response = String(result.replyText || '');
    report.imageReplies.push({ id: image.id, file: image.file, syntheticInput: image.kind === 'fixture_sintetica', bytes: imageBuffer.length, modelUsed: result.modelUsed, response, visionAnalyzed: false, falseVisualIdentification: /(?:reconheci|identifiquei|vejo na foto|a imagem mostra|é exatamente)/i.test(response) });
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
report.summary = {
  quickReplies: report.results.filter((item) => item.matchedPack).length,
  empty: report.results.filter((item) => item.empty || item.error).length,
  oldProduct: report.results.filter((item) => item.mentionsOldProduct).length,
  inventedPrice: report.results.filter((item) => item.inventedPrice).length,
  promisesResult: report.results.filter((item) => item.promisesResult).length,
  unansweredPriceAvailability: report.results.filter((item) => item.unansweredPriceAvailability).length,
  audioTranscriptReplies: report.audioTranscriptReplies.length,
  imageReplies: report.imageReplies.length,
  falseVisualIdentification: report.imageReplies.filter((item) => item.falseVisualIdentification).length,
};
await writeFile(path.join(dir, 'auditoria-whatsapp-texto.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ total: report.total, staged: report.staged, approved: report.approved, activeTemplates: report.activeTemplates, summary: report.summary }));
if (report.summary.empty || report.summary.oldProduct || report.summary.inventedPrice || report.summary.promisesResult || report.summary.unansweredPriceAvailability || report.summary.falseVisualIdentification) process.exitCode = 1;
