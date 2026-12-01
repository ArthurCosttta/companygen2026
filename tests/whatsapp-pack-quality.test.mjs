import test from 'node:test';
import assert from 'node:assert/strict';
import { repairWhatsappMaterialGeneralizations } from '../server/lib/whatsapp-pack-quality.mjs';

test('pack não atribui linho puro à camisa de algodão', () => {
  const brief = { catalogo: [{ nome: 'Conjunto Linho', descricao: 'Linho puro' }, { nome: 'Camisa Algodão Egípcio', descricao: 'Algodão egípcio' }] };
  const pack = { padroes: [], especificasDaPagina: [], objecoes: [{ id: 'o01', baloes: ['Entendo! As peças são de linho puro e alfaiataria com modelagem estruturada.', 'Quer conhecer a camisa?'] }] };
  const result = repairWhatsappMaterialGeneralizations(pack, brief);
  assert.deepEqual(result.repairs, ['o01']);
  assert.match(result.pack.objecoes[0].baloes[0], /composições diferentes/);
  assert.equal(result.pack.objecoes[0].baloes[1], 'Quer conhecer a camisa?');
});
