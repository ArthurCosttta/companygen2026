import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGeneratedCatalog } from '../server/lib/deepseek-single-package.mjs';
import { patchEditorialCatalogData, readEditorialCatalogData } from '../server/lib/editorial-catalog-data.mjs';

for (const count of [1, 51, 200]) test(`catálogo confirmado de ${count} itens vence omissão da IA`, () => {
  const catalog = Array.from({ length: count }, (_, index) => ({ sku: `SKU-${index}`, nome: `Item ${index}`, categoria: 'Teste',
    precoCentavos: index, estoque: 1, fotoRealUrl: null, variacoes: ['Padrão'] }));
  const omitted = validateGeneratedCatalog(catalog.slice(0, -1), catalog);
  assert.deepEqual(omitted.missingSkus, [`SKU-${count - 1}`]);
  const html = '<script id="cg-catalog-data" type="application/json">[]</script><div data-cg-catalog-root></div>';
  const result = patchEditorialCatalogData({ html, storeBrief: { empresa: { nome: 'Teste', segmento: 'Teste', whatsapp: '5511999999999' }, catalogo: catalog }, catalogo: catalog });
  assert.equal(result.patched, true);
  assert.deepEqual(readEditorialCatalogData(result.html).map((item) => item.sku), catalog.map((item) => item.sku));
});

test('SKU duplicado ou de outra loja reprova a saída', () => {
  const expected = [{ sku: 'A', nome: 'Da loja', precoCentavos: 100, fotoRealUrl: null }];
  assert.throws(() => validateGeneratedCatalog([expected[0], expected[0]], expected), /diverge/);
  assert.throws(() => validateGeneratedCatalog([{ sku: 'B', nome: 'Outra loja' }], expected), /diverge/);
});
