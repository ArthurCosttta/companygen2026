import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectCatalogBusinessMatch } from '../server/lib/catalog-business-match.mjs';

test('bloqueia catálogo jurídico numa loja de panetones antes de chamar o modelo', () => {
  const result = inspectCatalogBusinessMatch({
    primeiraTela: { nome: 'Vitrine de panetone', segmento: 'Panetones artesanais / confeitaria sazonal' },
    catalogoConfirmado: [
      { nome: 'Destaque Silva & Mendes Advocacia', categoria: 'Destaques' },
      { nome: 'Kit Especial Silva & Mendes Advocacia', categoria: 'Kits' },
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.catalog, 'advocacia_juridico');
});

test('permite catálogo coerente e catálogo misto', () => {
  const base = { primeiraTela: { nome: 'Vitrine de panetone', segmento: 'Panetones artesanais / confeitaria sazonal' } };
  assert.equal(inspectCatalogBusinessMatch({ ...base, catalogoConfirmado: [
    { nome: 'Panetone de pistache', categoria: 'Panetones' }, { nome: 'Chocotone belga', categoria: 'Panetones' },
  ] }).ok, true);
  assert.equal(inspectCatalogBusinessMatch({ ...base, catalogoConfirmado: [
    { nome: 'Panetone de pistache', categoria: 'Panetones' }, { nome: 'Caneca presente pet', categoria: 'Presentes' },
  ] }).ok, true);
});
