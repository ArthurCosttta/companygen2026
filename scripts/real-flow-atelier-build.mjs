import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildCompletePackage, callGlmCompletion } from '../server/lib/store-pipeline.mjs';
import { getActivePrompt } from '../server/lib/prompt-registry.mjs';
import { StoreBriefSchema } from '../shared/store-brief/store-brief-schema.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(repo, 'scratch', 'real-flow-atelier');
const understanding = JSON.parse(await readFile(path.join(artifactDir, 'understanding-result.json'), 'utf8'));
const storeBrief = StoreBriefSchema.parse(understanding.storeBrief);
const extraIds = ['campanha_natal_presente', 'combo_vip_upsell', 'oferta_entrada_downsell'];
const prompt = getActivePrompt('estacao2_editorial_html_v18');
const hash = createHash('sha256').update(prompt).digest('hex');
if (storeBrief.catalogo.length !== 3 || storeBrief.paginasSolicitadas.length !== 4) throw new Error('StoreBrief e telas extras não correspondem ao caso validado.');
if (process.argv.includes('--preflight')) {
  console.log(JSON.stringify({ ok: true, promptId: 'estacao2_editorial_html_v18', promptHash: hash, skus: storeBrief.catalogo.map((item) => item.sku), extras: extraIds }));
  process.exit(0);
}
const result = await buildCompletePackage({
  storeBrief, extraIds, rendererMode: 'editorial_html_v18', userId: 'real-flow-atelier',
  completionFn: async (args) => {
    if (process.argv.includes('--from-raw')) {
      const basename = args.stage === 'storefront' ? 'storefront-raw.html' : 'whatsapp-raw.txt';
      const content = await readFile(path.join(artifactDir, basename), 'utf8');
      const metrics = JSON.parse(await readFile(path.join(artifactDir, `${args.stage}-usage.json`), 'utf8'));
      return { content, ...metrics };
    }
    const response = await callGlmCompletion(args);
    await writeFile(path.join(artifactDir, args.stage === 'storefront' ? 'storefront-raw.html' : 'whatsapp-raw.txt'), response.content);
    await writeFile(path.join(artifactDir, `${args.stage}-usage.json`), JSON.stringify({ model: response.model, provider: response.provider, usage: response.usage, elapsedMs: response.elapsedMs }, null, 2));
    return response;
  },
});
await writeFile(path.join(artifactDir, 'vitrine.html'), result.vitrineHtml);
for (const [filename, html] of Object.entries(result.extraPages)) await writeFile(path.join(artifactDir, filename), html);
await writeFile(path.join(artifactDir, 'whatsapp-pack.json'), JSON.stringify(result.whatsappPack, null, 2));
await writeFile(path.join(artifactDir, 'package-metrics.json'), JSON.stringify({ rendererMode: result.rendererMode, promptId: result.promptId, promptHashes: result.promptHashes, providers: result.providers, model: result.model, usage: result.usage, elapsedMs: result.elapsedMs }, null, 2));
console.log(JSON.stringify({ ok: true, rendererMode: result.rendererMode, promptId: result.promptId, promptHashes: result.promptHashes, htmlLength: result.vitrineHtml.length, extraFiles: Object.keys(result.extraPages), whatsappMessages: result.whatsappPack.padroes.length + result.whatsappPack.especificasDaPagina.length + result.whatsappPack.objecoes.length, usage: result.usage }, null, 2));
