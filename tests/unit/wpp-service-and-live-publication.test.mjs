import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { classifyAndRespondWithLocalAi } from '../../server/whatsapp/core/index.mjs';
import { createPublishedStorefrontSnapshot } from '../../server/lib/storefront-publication.mjs';
import { publishStorefrontRevision, subscribePublishedStorefront } from '../../server/lib/storefront-publication-events.mjs';
import { loadStorefrontSnapshot } from '../../server/public-storefront-loader.mjs';
import { handleStorePipelineRoutes } from '../../server/lib/store-pipeline-routes.mjs';
import { stageWhatsappPack } from '../../server/whatsapp/stage-pack.mjs';

const profile = {
  business: { name: 'Ponte & Prado', segment: 'Advocacia', hours: 'Seg a Sáb · 09h às 19h' },
  agent: { name: 'Sofia' },
  whatsapp: { phoneE164: '+5511987654321' },
  catalog: { products: [
    { id: 'c1', sku: 'CONS-1', name: 'Consulta contratual · online', category: 'Consultas', stock: 0, trackStock: false, active: true, priceCents: 0 },
    { id: 'c2', sku: 'CONS-2', name: 'Consulta societária · online', category: 'Consultas', stock: 0, trackStock: false, active: true, priceCents: 0 },
  ] },
  publishedStore: { published: true, publicSlug: 'ponte-prado' },
};

test('Olá e Serviços usam resposta curta e catálogo real sem chamar modelo', async () => {
  const fetchImpl = async () => { throw new Error('modelo não deveria ser chamado'); };
  const first = await classifyAndRespondWithLocalAi({ messageText: 'Olá', customerName: 'Cliente QA', profile, fetchImpl, skipGlm: true, skipOllama: true });
  const second = await classifyAndRespondWithLocalAi({ messageText: 'Serviços', profile, fetchImpl, skipGlm: true, skipOllama: true,
    historyMessages: [{ sender: 'customer', text: 'Olá', customerName: 'Cliente' }, { sender: 'assistant', text: first.replyText, customerName: 'Cliente' }] });
  assert.equal(first.modelUsed, 'store-facts');
  assert.match(first.replyText, /serviço|consulta|áreas de atuação/i);
  assert.doesNotMatch(first.replyText, /Olá, Cliente|Como posso ajudar/);
  assert.equal(second.modelUsed, 'store-facts');
  assert.match(second.replyText, /Consulta contratual/);
  assert.match(second.replyText, /Consulta societária/);
  assert.doesNotMatch(second.replyText, /Aqui é Sofia|Me diga qual produto/);
});

test('edição do rascunho mantém o pacote público antigo até uma publicação completa', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cg-publication-'));
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const directory = path.join(root, ownerId);
  const previousPersistence = process.env.CG_PERSISTENCE;
  process.env.CG_PERSISTENCE = 'local';
  try {
    await mkdir(directory);
    const currentProfile = structuredClone(profile);
    currentProfile.catalog.products.push({ id: 'c3', sku: 'CONS-3', name: 'Novo serviço ainda não publicado', active: true, stock: 0, trackStock: false });
    await writeFile(path.join(directory, 'profile.json'), JSON.stringify({ revision: 8, data: currentProfile }));
    await writeFile(path.join(directory, 'storefront-cg1.json'), JSON.stringify({ htmlPublic: '<h1>Rascunho novo</h1>', staleCatalog: true }));
    const state = {
      rendererMode: 'editorial_html_v18', promptId: 'estacao2_editorial_html_v18',
      promptHashes: { storefront: 'hash-page', whatsapp: 'hash-wpp' },
      htmlPublic: '<h1>Versão publicada</h1>',
      extraPages: { 'triagem.html': '<h1>Triagem publicada</h1>' },
      storeBrief: { empresa: { nome: profile.business.name } }, whatsappPack: { padroes: [{}] },
      staleCatalog: false, staleWhatsapp: false,
    };
    const published = createPublishedStorefrontSnapshot({ state, profile, profileRevision: 7 });
    await writeFile(path.join(directory, 'storefront-cg1-published.json'), JSON.stringify(published));
    const readJsonFile = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; } };
    const loaded = await loadStorefrontSnapshot({ lookupKey: ownerId, root, readJsonFile });
    assert.equal(loaded.ok, true);
    assert.equal(loaded.cg1PublicHtml, '<h1>Versão publicada</h1>');
    assert.equal(loaded.extraPages['triagem.html'], '<h1>Triagem publicada</h1>');
    assert.equal(loaded.profile.catalog.products.length, 2);
    assert.equal(loaded.publicationRevision, 1);
    await rm(path.join(directory, 'storefront-cg1-published.json'));
    currentProfile.publishedStore.snapshotRequired = true;
    await writeFile(path.join(directory, 'profile.json'), JSON.stringify({ revision: 9, data: currentProfile }));
    await writeFile(path.join(directory, 'storefront-cg1.json'), JSON.stringify({
      rendererMode: 'editorial_html_v18', promptId: 'estacao2_editorial_html_v18',
      promptHashes: { storefront: 'hash-page' }, htmlPublic: '<h1>Pacote incompleto</h1>', staleCatalog: false,
    }));
    const uncommitted = await loadStorefrontSnapshot({ lookupKey: ownerId, root, readJsonFile });
    assert.equal(uncommitted.ok, false);
    assert.equal(uncommitted.status, 409);
  } finally {
    if (previousPersistence === undefined) delete process.env.CG_PERSISTENCE;
    else process.env.CG_PERSISTENCE = previousPersistence;
    await rm(root, { recursive: true, force: true });
  }
});

test('evento de publicação informa a revisão somente aos assinantes da loja', () => {
  const seen = [];
  const unsubscribe = subscribePublishedStorefront('loja-a', (revision) => seen.push(revision));
  publishStorefrontRevision('loja-b', 2);
  publishStorefrontRevision('loja-a', 3);
  unsubscribe();
  publishStorefrontRevision('loja-a', 4);
  assert.deepEqual(seen, [3]);
});

test('pré-checagem bloqueia telefone fictício antes de gerar a página', async () => {
  let result;
  const invalidProfile = { ...profile, whatsapp: { phoneE164: '+5500000000000' } };
  const handled = await handleStorePipelineRoutes({ method: 'POST', url: '/api/workspace/cg1/publish-preflight' }, {}, {
    pathname: '/api/workspace/cg1/publish-preflight', directory: 'unused', user: { id: 'shop-1' },
    readJson: async () => ({}),
    loadProfileState: async () => ({ current: { revision: 2, data: invalidProfile } }),
    send: (_res, status, payload) => { result = { status, payload }; },
  });
  assert.equal(handled, true);
  assert.equal(result.status, 422);
  assert.match(result.payload.error, /WhatsApp real/);
});

test('publicar grava HTML, telas extras e Pack WhatsApp na mesma revisão', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cg-publish-route-'));
  const previousPersistence = process.env.CG_PERSISTENCE;
  process.env.CG_PERSISTENCE = 'local';
  const ownerId = '22222222-2222-4222-8222-222222222222';
  const directory = path.join(root, ownerId);
  try {
    await mkdir(directory);
    const storeBrief = {
      empresa: { nome: profile.business.name, segmento: 'Advocacia', whatsapp: '5511999999999' },
      catalogo: [{ sku: 'CONS-1', nome: 'Consulta contratual', categoria: 'Consultas', precoCentavos: null, estoque: null, variacoes: ['online'], fotoRealUrl: null }],
    };
    const message = (index) => ({ id: `msg_${index}`, gatilho: `pergunta ${index}`, baloes: ['Posso verificar este serviço para você.'] });
    const whatsappPack = {
      padroes: Array.from({ length: 10 }, (_, index) => message(index)),
      especificasDaPagina: Array.from({ length: 10 }, (_, index) => message(index + 10)),
      objecoes: Array.from({ length: 10 }, (_, index) => message(index + 20)),
    };
    const state = {
      baseRevision: '7', rendererMode: 'editorial_html_v18', promptId: 'estacao2_editorial_html_v18',
      promptHashes: { storefront: 'hash-page', whatsapp: 'hash-wpp' },
      htmlPublic: '<h1>Vitrine pronta</h1>', extraPages: { 'triagem.html': '<h1>Triagem pronta</h1>' },
      storeBrief, whatsappPack, staleCatalog: false, staleWhatsapp: false,
    };
    await writeFile(path.join(directory, 'storefront-cg1.json'), JSON.stringify(state));
    const readJsonFile = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; } };
    const atomicWriteJson = async (file, data) => writeFile(file, JSON.stringify(data));
    let result;
    let currentRevision = 7;
    let currentProfile = profile;
    const routeContext = {
      pathname: '/api/workspace/cg1/publish', directory, root, user: { id: ownerId },
      readJson: async () => ({ expectedRevision: currentRevision }), readJsonFile, atomicWriteJson,
      loadProfileState: async () => ({ current: { revision: currentRevision, data: currentProfile } }),
      saveProfileState: async (_user, _directory, _revision, nextProfile) => {
        currentRevision += 1;
        currentProfile = nextProfile;
        return { revision: currentRevision, profile: nextProfile };
      },
      send: (_res, status, payload) => { result = { status, payload }; },
    };
    const handled = await handleStorePipelineRoutes({ method: 'POST', url: '/api/workspace/cg1/publish' }, {}, routeContext);
    assert.equal(handled, true);
    assert.equal(result.status, 200);
    assert.equal(result.payload.publicationRevision, 1);
    const published = await readJsonFile(path.join(directory, 'storefront-cg1-published.json'));
    assert.equal(published.htmlPublic, state.htmlPublic);
    assert.equal(published.extraPages['triagem.html'], state.extraPages['triagem.html']);
    assert.equal(published.whatsappPack.padroes.length, 10);
    assert.equal(published.sourceProfileRevision, 8);
    assert.equal((await readJsonFile(path.join(directory, 'storefront-cg1.json'))).baseRevision, '8');
    const flows = await readJsonFile(path.join(directory, 'whatsapp_flows.json'));
    assert.equal(flows.flows.filter((flow) => flow.id.startsWith('cg1_')).length, 30);
    await handleStorePipelineRoutes({ method: 'POST', url: '/api/workspace/cg1/publish' }, {}, routeContext);
    assert.equal(result.status, 200);
    assert.equal(result.payload.publicationRevision, 2);
  } finally {
    if (previousPersistence === undefined) delete process.env.CG_PERSISTENCE;
    else process.env.CG_PERSISTENCE = previousPersistence;
    await rm(root, { recursive: true, force: true });
  }
});

test('nova publicação ativa apenas a revisão atual do Pack', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cg-flow-revision-'));
  const readJsonFile = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; } };
  const atomicWriteJson = async (file, data) => writeFile(file, JSON.stringify(data));
  const pack = { padroes: [], especificasDaPagina: [], objecoes: [] };
  for (const [group, base] of [['padroes', 0], ['especificasDaPagina', 10], ['objecoes', 20]]) {
    pack[group] = Array.from({ length: 10 }, (_, index) => ({ id: `m${base + index}`, gatilho: `dúvida ${base + index}`, baloes: ['Resposta confirmada.'] }));
  }
  const firstProfile = structuredClone(profile);
  try {
    await stageWhatsappPack({ storeId: 'shop-1', profile: firstProfile, pack, directory, readJsonFile, atomicWriteJson });
    await writeFile(path.join(directory, 'storefront-cg1.json'), JSON.stringify({ staleCatalog: false, staleWhatsapp: false }));
    const changedProfile = structuredClone(firstProfile);
    changedProfile.catalog.products[0].name = 'Consulta contratual atualizada';
    await stageWhatsappPack({ storeId: 'shop-1', profile: changedProfile, pack, directory, readJsonFile, atomicWriteJson });
    let flows = (await readJsonFile(path.join(directory, 'whatsapp_flows.json'))).flows;
    assert.equal(flows.filter((flow) => flow.id.startsWith('cg1_') && flow.enabledInBot).length, 30);
    assert.equal(flows.filter((flow) => flow.id.startsWith('cg1_') && !flow.enabledInBot).length, 30);
    assert.equal(flows.filter((flow) => flow.id.startsWith('cg1_') && flow.status === 'approved').length, 60);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
