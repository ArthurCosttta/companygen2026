import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callGlmCompletion, extractPageContext, generateWhatsappPackWithGlm } from '../server/lib/store-pipeline.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(repo, 'scratch', 'real-flow-atelier');
const understanding = JSON.parse(await readFile(path.join(artifactDir, 'understanding-result.json'), 'utf8'));
const html = await readFile(path.join(artifactDir, 'vitrine.html'), 'utf8');
const extraPages = Object.fromEntries(await Promise.all(['campanha-natal.html', 'combo-vip-upsell.html', 'oferta-entrada-downsell.html'].map(async (name) => [name, await readFile(path.join(artifactDir, name), 'utf8')])));
const paginaGerada = extractPageContext({ html, extraPages, storeBrief: understanding.storeBrief });
const pack = await generateWhatsappPackWithGlm({
  storeBrief: understanding.storeBrief, paginaGerada, userId: 'real-flow-atelier',
  completionFn: async (args) => {
    const response = await callGlmCompletion(args);
    await writeFile(path.join(artifactDir, 'whatsapp-raw-v2.txt'), response.content);
    await writeFile(path.join(artifactDir, 'whatsapp-usage-v2.json'), JSON.stringify({ model: response.model, provider: response.provider, usage: response.usage, elapsedMs: response.elapsedMs }, null, 2));
    return response;
  },
});
await writeFile(path.join(artifactDir, 'whatsapp-pack.json'), JSON.stringify(pack, null, 2));
const prior = JSON.parse(await readFile(path.join(artifactDir, 'package-metrics.json'), 'utf8'));
await writeFile(path.join(artifactDir, 'package-metrics.json'), JSON.stringify({ ...prior, promptHashes: { ...prior.promptHashes, whatsapp: pack.promptHash }, usage: { ...prior.usage, whatsapp: pack.usage }, elapsedMs: { ...prior.elapsedMs, whatsapp: pack.elapsedMs } }, null, 2));
console.log(JSON.stringify({ ok: true, messages: pack.padroes.length + pack.especificasDaPagina.length + pack.objecoes.length, promptHash: pack.promptHash, usage: pack.usage }));
