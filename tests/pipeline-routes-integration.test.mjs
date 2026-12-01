import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { handleStorePipelineRoutes } from '../server/lib/store-pipeline-routes.mjs';

test('build-package rejeita o atalho antigo sem persistir vitrine, mesmo em modo de teste', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cg-pipeline-route-'));
  try {
    const profile = {
      business: { name: 'Atelier Teste', segment: 'Moda', description: 'Linho sob medida' },
      whatsapp: { phoneE164: '+5511999998888' },
      catalog: { products: [{ sku: 'A-1', name: 'Vestido Linho', category: 'Vestidos', priceCents: 23900 }] },
      publishedStore: { publicSlug: 'atelier-teste', published: true },
    };
    const brief = {
      empresa: { nome: 'Atelier Teste', segmento: 'Moda', whatsapp: '5511999998888' },
      catalogo: [{ sku: 'A-1', nome: 'Vestido Linho', precoCentavos: 23900 }],
    };
    const readJsonFile = async (file, fallback) => {
      try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
    };
    const atomicWriteJson = async (file, value) => writeFile(file, JSON.stringify(value), 'utf8');
    const ctx = {
      allowOfflineFixtures: true,
      directory, user: { id: 'user-1' }, readJsonFile, atomicWriteJson,
      loadProfileState: async () => ({ current: { revision: 1, data: profile } }),
      readJson: async () => ({ storeBrief: brief, extraIds: ['campanha_natal_presente', 'combo_vip_upsell', 'oferta_entrada_downsell'], skipGlm: true }),
      send: (_res, status, data) => { ctx.response = { status, data }; },
    };
    const handled = await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/build-package' }, {}, ctx);
    assert.equal(handled, true);
    assert.equal(ctx.response.status, 403);
    const state = await readJsonFile(path.join(directory, 'storefront-cg1.json'), null);
    assert.equal(state, null);
    const flows = await readJsonFile(path.join(directory, 'whatsapp_flows.json'), null);
    assert.equal(flows, null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('compilador antigo não cria vitrine genérica antes das cinco perguntas', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cg-no-legacy-autocompile-'));
  try {
    const ctx = {
      directory,
      user: { id: 'user-1' },
      readJson: async () => ({ skipGlm: true }),
      readJsonFile: async (_file, fallback) => fallback,
      loadProfileState: async () => ({ current: { revision: 1, data: { business: { name: 'Loja Teste' }, catalog: { products: [{ sku: 'A-1', name: 'Item' }] } } } }),
      send: (_res, status, data) => { ctx.response = { status, data }; },
    };
    const handled = await handleStorePipelineRoutes({ method: 'POST', url: '/api/workspace/cg1/compile' }, {}, ctx);
    assert.equal(handled, true);
    assert.equal(ctx.response.status, 409);
    assert.match(ctx.response.data.error, /cinco perguntas/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('adicionar página exige vitrine editorial comprovada', async () => {
  const ctx = {
    user: { id: 'user-1' }, directory: 'unused',
    readJson: async () => ({ title: 'Nova coleção' }),
    readJsonFile: async (_file, fallback) => fallback,
    send: (_res, status, data) => { ctx.response = { status, data }; },
  };
  await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/add-page' }, {}, ctx);
  assert.equal(ctx.response.status, 409);
  assert.match(ctx.response.data.error, /vitrine editorial/);
});

test('build-package autenticado recusa fallback genérico sem provedor', async () => {
  const ctx = {
    user: { id: 'user-1' },
    readJson: async () => ({ skipGlm: true, storeBrief: { empresa: { nome: 'Teste' } } }),
    send: (_res, status, data) => { ctx.response = { status, data }; },
  };
  const handled = await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/build-package' }, {}, ctx);
  assert.equal(handled, true);
  assert.equal(ctx.response.status, 403);
  assert.match(ctx.response.data.error, /prompts/);
});

test('rotas publicáveis recusam o blueprint antigo antes de chamar IA', async () => {
  const urls = ['/api/pipeline/generate-storefront', '/api/pipeline/build-package'];
  for (const url of urls) {
    const ctx = {
      user: { id: 'user-1' },
      readJson: async () => ({ rendererMode: 'blueprint_json', storeBrief: { empresa: { nome: 'Loja Teste' } } }),
      send: (_res, status, data) => { ctx.response = { status, data }; },
    };
    const handled = await handleStorePipelineRoutes({ method: 'POST', url }, {}, ctx);
    assert.equal(handled, true);
    assert.equal(ctx.response.status, 409);
    assert.match(ctx.response.data.error, /editorial|build-package/);
  }
});

test('WhatsApp só nasce depois da página editorial e bloqueia pack vencido', async () => {
  const ctx = {
    user: { id: 'user-1' }, directory: 'unused',
    readJson: async () => ({ storeBrief: { empresa: { nome: 'Loja Teste' } } }),
    readJsonFile: async (_file, fallback) => fallback,
    send: (_res, status, data) => { ctx.response = { status, data }; },
  };
  await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/whatsapp-pack' }, {}, ctx);
  assert.equal(ctx.response.status, 409);
  assert.match(ctx.response.data.error, /vitrine editorial/);

});

test('servidor exige cinco respostas e clientJobId antes da geração paga', async () => {
  const ctx = {
    user: { id: 'user-1' }, directory: 'unused',
    readJson: async () => ({ input: { catalogoConfirmado: [{ sku: 'A-1' }], perguntasERespostas: [{ id: 'q_1', answer: 'Sim' }] } }),
    readJsonFile: async (_file, fallback) => fallback,
    send: (_res, status, data) => { ctx.response = { status, data }; },
  };
  await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/understand-business' }, {}, ctx);
  assert.equal(ctx.response.status, 409);
  assert.match(ctx.response.data.error, /cinco perguntas/);

  ctx.readJson = async () => ({ storeBrief: { empresa: { nome: 'Loja Teste' }, catalogo: [{ sku: 'A-1' }] } });
  await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/build-package' }, {}, ctx);
  assert.equal(ctx.response.status, 400);
  assert.match(ctx.response.data.error, /Identificador/);
});

test('build-package bloqueia catálogo de outro nicho antes de crédito e IA', async () => {
  const traces = [];
  const ctx = {
    user: { id: 'user-1' }, directory: 'unused',
    readJson: async () => ({ clientJobId: 'job_panettone_123456', extraIds: [],
      input: { primeiraTela: { nome: 'Vitrine de panetone', segmento: 'Confeitaria' },
        catalogoConfirmado: [{ nome: 'Consulta Silva Mendes Advocacia' }, { nome: 'Contrato Silva Mendes Advocacia' }] } }),
    readJsonFile: async (_file, fallback) => fallback,
    atomicWriteJson: async (_file, value) => { traces.push(value); },
    send: (_res, status, data) => { ctx.response = { status, data }; },
  };
  await handleStorePipelineRoutes({ method: 'POST', url: '/api/pipeline/build-package' }, {}, ctx);
  assert.equal(ctx.response.status, 409);
  assert.equal(ctx.response.data.code, 'CATALOG_BUSINESS_MISMATCH');
  assert.deepEqual(traces.filter((entry) => entry.status).map((entry) => entry.status).filter((_, index) => index % 2 === 0),
    ['received', 'blocked_catalog_mismatch']);
});
