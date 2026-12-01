import { normalizeText } from './normalize-text.mjs';

export function resolveItem(message, products = [], classification = {}) {
  const detected = classification.itemsDetected?.[0];
  if (detected) {
    const exact = products.find((item) => item.id === detected.productId || item.sku === detected.sku);
    if (exact) return exact;
  }
  const query = normalizeText(message);
  if (!query) return null;
  const candidates = products.map((item) => {
    const name = normalizeText(item.name);
    const sku = normalizeText(item.sku || item.id);
    const score = sku.length >= 3 && query.split(' ').includes(sku) ? 100
      : name.length >= 5 && query.includes(name) ? name.length + 20 : 0;
    return { item, score };
  }).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  if (!candidates.length || candidates[0].score === candidates[1]?.score) return null;
  return candidates[0].item;
}
