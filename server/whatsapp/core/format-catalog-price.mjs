import { formatBRL } from './format-brl.mjs';

export function formatCatalogPrice(priceCents = 0) {
  return Number(priceCents) > 0 ? formatBRL(priceCents) : 'sob consulta';
}
