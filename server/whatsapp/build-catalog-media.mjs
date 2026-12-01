import { isValidProductMediaUrl } from './core/is-valid-product-media-url.mjs';
import { confirmedPrice } from './confirmed-price.mjs';
import { resolveItem } from './resolve-item.mjs';
import { normalizeText } from './normalize-text.mjs';

export function buildCatalogMedia({ messageText = '', products = [], customerName = '' }) {
  const query = normalizeText(messageText);
  if (!/\b(foto|fotos|imagem|imagens|catalogo|look|looks)\b/.test(query)) return [];
  const named = resolveItem(messageText, products);
  const available = products.filter((item) => item.active !== false && isValidProductMediaUrl(item.imageUrl));
  const selected = named && isValidProductMediaUrl(named.imageUrl) ? [named] : available.slice(0, 3);
  const safeName = String(customerName || 'Cliente').trim() || 'Cliente';
  return selected.map((item) => {
    const price = confirmedPrice(item)
      ? ` — ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.priceCents / 100)}`
      : '';
    return { url: item.imageUrl, caption: `${safeName}, ${item.name}${price}.`, productId: item.id || item.sku };
  });
}
