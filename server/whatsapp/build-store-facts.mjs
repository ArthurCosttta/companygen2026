import { resolveItem } from './resolve-item.mjs';
import { isService } from './is-service.mjs';
import { confirmedPrice } from './confirmed-price.mjs';

export function buildStoreFacts({ messageText, products = [], profile = {}, classification = {} }) {
  const matched = resolveItem(messageText, products, classification);
  const selected = matched ? [matched] : products.slice(0, 20);
  const lines = selected.map((item) => {
    const price = confirmedPrice(item) ? `R$ ${(item.priceCents / 100).toFixed(2).replace('.', ',')}` : 'preço não confirmado';
    return `${item.sku || item.id}: ${item.name}; ${isService(item, profile) ? 'serviço' : 'produto'}; ${price}; descrição: ${String(item.description || 'não informada').slice(0, 450)}`;
  });
  return { matched, text: lines.join('\n'), totalItems: products.length, selectedItems: selected.length };
}
