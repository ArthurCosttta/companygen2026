import test from 'node:test';
import assert from 'node:assert/strict';
import { StoreBriefSchema } from '../shared/store-brief/store-brief-schema.mjs';
import { understandBusinessWithGlm, catalogPromptSummary } from '../server/lib/store-pipeline.mjs';
import { patchEditorialCatalogData, readEditorialCatalogData } from '../server/lib/editorial-catalog-data.mjs';

const catalogo = Array.from({ length: 200 }, (_, index) => ({
  sku: `TEST-${index + 1}`, nome: `Produto ${index + 1}`, categoria: `Categoria ${Math.floor(index / 20) + 1}`,
  descricao: '', especificacoes: [], precoCentavos: 1000 + index * 100, unidadeVenda: 'unidade',
  estoque: index, variacoes: ['Padrão'], fotoRealUrl: null,
}));
const empresa = { nome: 'Loja Teste', segmento: 'Loja de variedades', whatsapp: '5500000000000' };

test('entendimento usa amostra na IA e anexa os 200 SKUs confirmados sem perdas', async () => {
  const result = await understandBusinessWithGlm({
    input: { primeiraTela: { ...empresa, businessModel: 'produtos' }, catalogoConfirmado: catalogo, perguntasERespostas: [], telasEscolhidas: [{ id: 'vitrine', titulo: 'Vitrine', objetivo: 'Buscar itens' }] },
    completionFn: async ({ userContent }) => {
      const sent = JSON.parse(userContent);
      assert.equal(sent.catalogoResumo.totalItens, 200);
      assert.equal(sent.catalogoConfirmado.length, 10);
      assert.equal(new Set(sent.catalogoConfirmado.map((item) => item.categoria)).size, 10);
      return { content: JSON.stringify({ status: 'ready', storeBrief: { empresa, catalogo: [], paginasSolicitadas: [{ id: 'vitrine', titulo: 'Vitrine', objetivo: 'Buscar itens' }] } }), model: 'mock', provider: 'local', usage: null, elapsedMs: 0 };
    },
  });
  assert.equal(result.storeBrief.catalogo.length, 200);
  assert.deepEqual(result.storeBrief.catalogo.map((item) => item.sku), catalogo.map((item) => item.sku));
});

test('farmácia incompleta é interrompida antes de gastar tokens', async () => {
  let called = false;
  const result = await understandBusinessWithGlm({
    input: { primeiraTela: { ...empresa, nome: 'Farmácia Teste', segmento: 'Farmácia', businessModel: 'produtos' }, catalogoConfirmado: catalogo, perguntasERespostas: [], telasEscolhidas: [{ id: 'vitrine', titulo: 'Vitrine', objetivo: 'Buscar itens' }] },
    completionFn: async () => { called = true; throw new Error('Não deveria chamar IA'); },
  });
  assert.equal(called, false);
  assert.equal(result.status, 'needs_input');
  assert.equal(result.generationTrace.phase, 'preflight_before_llm');
  assert.deepEqual(result.generationTrace.issues.map(({ code }) => code).sort(), [
    'PHARMACY_LOGO_MISSING', 'PHARMACY_PRODUCT_PHOTOS_LOW', 'PHARMACY_WITHOUT_MEDICINES',
  ]);
});

test('catálogo embutido aceita atualização de 1 para 200 itens', () => {
  const brief = StoreBriefSchema.parse({ empresa, catalogo: catalogo.slice(0, 1) });
  const html = `<div data-cg-catalog-root></div><script id="cg-catalog-data" type="application/json">${JSON.stringify(brief.catalogo)}</script>`;
  const patched = patchEditorialCatalogData({ html, storeBrief: brief, catalogo });
  assert.equal(patched.patched, true);
  assert.equal(readEditorialCatalogData(patched.html).length, 200);
  assert.equal(readEditorialCatalogData(patched.html)[199].sku, 'TEST-200');
});

test('amostra de 24 itens representa todas as categorias sem dominar a primeira', () => {
  const farmacia = Array.from({ length: 200 }, (_, index) => ({
    sku: `F-${index}`, categoria: index < 20 ? 'Medicamentos' : index < 110 ? 'Pele e cuidados' : index < 150 ? 'Higiene' : index < 180 ? 'Cabelos' : 'Saúde bucal',
  }));
  const summary = catalogPromptSummary(farmacia);
  assert.equal(summary.amostra.length, 24);
  assert.equal(new Set(summary.amostra.slice(0, 5).map((item) => item.categoria)).size, 5);
  assert.ok(summary.amostra.filter((item) => item.categoria === 'Medicamentos').length <= 4);
  assert.ok(summary.amostra.filter((item) => item.categoria === 'Pele e cuidados').length >= 7);
});
