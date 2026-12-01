import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { buildCodexAuthoredPackage } from '../server/lib/store-pipeline.mjs';

const root = path.resolve('scratch/thirteen-new-profiles/ponte-e-prado');
const readJson = async (name) => JSON.parse(await readFile(path.join(root, name), 'utf8'));

try {
  const out = await buildCodexAuthoredPackage({
    input: await readJson('input-enviado-entendimento.txt'),
    questionsJson: (await readJson('perguntas-internas.json')).quality.questionsJson,
    storeBrief: await readJson('store-brief-interno.json'),
    vitrineHtml: await readFile(path.join(root, 'vitrine-preview-autoral.html'), 'utf8'),
    extraPages: { 'oferta-entrada-downsell.html': await readFile(path.join(root, 'oferta-entrada-downsell.html'), 'utf8') },
    extraIds: ['oferta_entrada_downsell'],
    whatsappPack: await readJson('whatsapp-pack-interno.json'),
  });
  console.log(JSON.stringify({ ok: true, source: out.source, htmlLength: out.vitrineHtml.length, items: out.storeBrief.catalogo.length, messages: out.whatsappPack.padroes.length + out.whatsappPack.especificasDaPagina.length + out.whatsappPack.objecoes.length, rendererMode: out.rendererMode, promptId: out.promptId }));
} catch (error) {
  console.error(JSON.stringify({ ok: false, code: error.code || null, message: error.message, issues: error.issues || null }));
  process.exitCode = 1;
}
