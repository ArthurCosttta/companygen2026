import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { buildCodexAuthoredPackage } from '../server/lib/store-pipeline.mjs';
import { normalizeProfile } from '../server/sync-engine.mjs';
import { handleStorePipelineRoutes } from '../server/lib/store-pipeline-routes.mjs';

const root = path.resolve('scratch/thirteen-new-profiles/ponte-e-prado');
const readJson = async (name) => JSON.parse(await readFile(path.join(root, name), 'utf8'));

test('pacote autoral atravessa entendimento, página e WhatsApp sem chamar provedor', async () => {
  const output = await buildCodexAuthoredPackage({
    input: await readJson('input-enviado-entendimento.txt'),
    questionsJson: (await readJson('perguntas-internas.json')).quality.questionsJson,
    storeBrief: await readJson('store-brief-interno.json'),
    vitrineHtml: await readFile(path.join(root, 'vitrine-preview-autoral.html'), 'utf8'),
    extraPages: { 'oferta-entrada-downsell.html': await readFile(path.join(root, 'oferta-entrada-downsell.html'), 'utf8') },
    extraIds: ['oferta_entrada_downsell'],
    whatsappPack: await readJson('whatsapp-pack-interno.json'),
  });
  assert.equal(output.source, 'codex_author_internal');
  assert.equal(output.providers.storefront, 'codex-author');
  assert.equal(output.providers.whatsapp, 'codex-author');
  assert.equal(output.storeBrief.catalogo.length, 14);
  assert.equal(Object.keys(output.extraPages).length, 1);
  assert.equal(output.whatsappPack.padroes.length + output.whatsappPack.especificasDaPagina.length + output.whatsappPack.objecoes.length, 30);
  assert.equal(output.generationTrace.publishableModelOutput, false);
});

test('ficha preserva dados desconhecidos e tipo de serviço após normalizar', () => {
  const profile = normalizeProfile({
    business: { name: 'Ponte & Prado', segment: 'Advocacia', businessModel: 'servicos', hours: '', deliveryModes: [] },
    payment: { acceptedMethods: [] },
    catalog: { products: [{ id: 'PP-001', sku: 'PP-001', name: 'Consulta contratual', priceCents: 0, priceConfirmed: false, itemType: 'servico_agendado', trackStock: false }] },
  });
  assert.equal(profile.business.hours, '');
  assert.deepEqual(profile.business.deliveryModes, []);
  assert.deepEqual(profile.payment.acceptedMethods, []);
  assert.equal(profile.catalog.products[0].priceConfirmed, false);
  assert.equal(profile.catalog.products[0].trackStock, false);
  assert.equal(profile.catalog.products[0].itemType, 'servico_agendado');
});

test('importação local recusa perguntas inválidas com erro acionável', async () => {
  const previousPersistence = process.env.CG_PERSISTENCE;
  const previousToggle = process.env.CG_ENABLE_AUTHOR_IMPORT;
  process.env.CG_PERSISTENCE = 'local';
  process.env.CG_ENABLE_AUTHOR_IMPORT = '1';
  try {
    const ctx = {
      user: { id: 'test-user' },
      readJson: async () => ({ input: { catalogoConfirmado: [], perguntasERespostas: [] }, questionsJson: {} }),
      send: (_res, status, data) => { ctx.response = { status, data }; },
    };
    await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/import-authored-package' }, {}, ctx);
    assert.equal(ctx.response.status, 422);
    assert.match(ctx.response.data.error, /Cinco perguntas autorais inválidas/);
  } finally {
    if (previousPersistence === undefined) delete process.env.CG_PERSISTENCE;
    else process.env.CG_PERSISTENCE = previousPersistence;
    if (previousToggle === undefined) delete process.env.CG_ENABLE_AUTHOR_IMPORT;
    else process.env.CG_ENABLE_AUTHOR_IMPORT = previousToggle;
  }
});
