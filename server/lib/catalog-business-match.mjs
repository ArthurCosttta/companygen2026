import { classifyBusinessArchetype } from '../../shared/formula-ir/spreadsheet-intelligence.mjs';

export function inspectCatalogBusinessMatch(input) {
  const first = input?.primeiraTela || {};
  const products = Array.isArray(input?.catalogoConfirmado) ? input.catalogoConfirmado : [];
  if (products.length < 2) return { ok: true };
  const business = classifyBusinessArchetype({
    segment: String(first.segmento || ''), storeName: String(first.nome || ''), products: [],
  }).archetype;
  const itemKinds = products.map((item) => classifyBusinessArchetype({
    segment: '', storeName: '', products: [{ name: item.nome || item.name, category: item.categoria || item.category }],
  }).archetype);
  const catalog = itemKinds[0];
  if (business !== 'varejo_geral' && catalog !== 'varejo_geral' && catalog !== business && itemKinds.every((kind) => kind === catalog)) {
    return { ok: false, business, catalog };
  }
  return { ok: true };
}
