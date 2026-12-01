import { STOPWORDS } from './stopwords.mjs';
import { normalizeForMatch } from './normalize-for-match.mjs';

export function findBestCatalogProduct(queryText, products = [], { includeOutOfStock = false } = {}) {
  const activeProducts = products.filter(
    (p) => p && p.active !== false && (includeOutOfStock || p.trackStock === false || Number(p.stock ?? 10) > 0),
  );
  const normQuery = normalizeForMatch(queryText);
  if (!normQuery || activeProducts.length === 0) return null;

  const queryTokens = new Set(normQuery.match(/[\p{L}\d]+/gu) || []);
  let bestProduct = null;
  let bestScore = 0;

  for (const product of activeProducts) {
    const normName = normalizeForMatch(product.name);
    const normSku = normalizeForMatch(product.sku);
    const normId = normalizeForMatch(product.id);

    if (normSku && queryTokens.has(normSku)) return product;
    if (normId && queryTokens.has(normId)) return product;
    if (normName && normQuery.includes(normName)) {
      const score = 100 + normName.length;
      if (score > bestScore) {
        bestScore = score;
        bestProduct = product;
      }
      continue;
    }

    const nameTokens = (normName.match(/[\p{L}\d]+/gu) || []).filter(
      (t) => t.length >= 3 && !STOPWORDS.has(t),
    );
    if (nameTokens.length === 0) continue;

    let hits = 0;
    for (const token of nameTokens) {
      if (queryTokens.has(token)) {
        hits += 1;
      } else if (token.endsWith('s') && queryTokens.has(token.slice(0, -1))) {
        hits += 0.9;
      } else if (queryTokens.has(`${token}s`)) {
        hits += 0.9;
      }
    }

    const ratio = hits / nameTokens.length;
    if (hits >= 1 && (ratio >= 0.5 || hits >= 2)) {
      const score = hits * 10 + ratio;
      if (score > bestScore) {
        bestScore = score;
        bestProduct = product;
      }
    }
  }

  return bestProduct;
}
