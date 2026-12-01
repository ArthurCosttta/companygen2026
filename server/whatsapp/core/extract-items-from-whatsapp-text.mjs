import { findBestCatalogProduct } from './find-best-catalog-product.mjs';
import { catalogItemFacts } from './catalog-item-facts.mjs';

export function extractItemsFromWhatsappText(messageText, products = []) {
  const activeProducts = products.filter((p) => p && p.active !== false);
  const rawLines = String(messageText || '').split(/\r?\n/);
  const lines = [];
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    // Split multi-item single-line clauses like "2 Tênis Runner Pro e 1 Camiseta Dry Fit"
    const subClauses = trimmed
      .split(/\s*,\s*|\s+\+\s+|\s+e\s+(?=(?:\d{1,3}\s*(?:[x×]|unidades?|un\b|kits?|pe[çc]as?)?\s*(?:de\s+)?)[A-Za-zÀ-ÿ])/i)
      .map((s) => s.trim())
      .filter(Boolean);
    lines.push(...(subClauses.length > 0 ? subClauses : [trimmed]));
  }
  const itemsBySku = new Map();

  const pushMatchedItem = (product, qty) => {
    const safeQty = Math.max(1, Math.min(999, Math.round(qty || 1)));
    const unitPriceCents = Math.max(0, Math.round(Number(product.priceCents) || 0));
    const facts = catalogItemFacts(product);
    const key = String(product.sku || product.id || product.name);
    const existing = itemsBySku.get(key);
    if (existing) {
      const nextQty = Math.min(999, existing.quantity + safeQty);
      existing.quantity = nextQty;
      existing.lineTotalCents = unitPriceCents * nextQty;
      return;
    }
    itemsBySku.set(key, {
      productId: product.id,
      sku: product.sku,
      name: product.name,
      variation: product.variation || 'Padrão',
      itemKind: facts.isService ? 'service' : 'product',
      priceConfirmed: facts.hasConfirmedPrice,
      quantity: safeQty,
      unitPriceCents,
      lineTotalCents: unitPriceCents * safeQty,
      imageUrl: product.imageUrl || '',
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const skuMatch = line.match(/\bSKU[:\s#-]*([A-Za-z0-9_-]+)/i);
    const qtyPrefix = line.match(
      /^(?:[•*\-]\s*)?(\d+)\s*(?:[x×]|unidades?|un\b|kits?|pe[çc]as?)\s*(?:de\s+)?(.+)$/i,
    );
    const qtyInline = line.match(
      /(\d+)\s*(?:[x×]|unidades?|un\b|kits?|pe[çc]as?)\s*(?:de\s+)?([^\r\n.,;!?]+)/i,
    );
    const qtyVerb = line.match(
      /\b(?:quero|comprar|pedir|levar|vou\s+(?:querer|levar)|manda|envia|separa)\s+(\d{1,3})(?!\s*(?:reais|%|\$))\s+(?:(?:[x×]|unidades?|un\b|kits?|pe[çc]as?)\s+)?(?:de\s+)?([^\r\n.,;!?]+)/i,
    );

    const qty = qtyPrefix
      ? Number(qtyPrefix[1])
      : qtyInline
        ? Number(qtyInline[1])
        : qtyVerb
          ? Number(qtyVerb[1])
          : 1;

    let matched = null;
    if (skuMatch) {
      const code = skuMatch[1].toUpperCase();
      matched = activeProducts.find((p) => String(p.sku || '').toUpperCase() === code) || null;
    }

    if (!matched) {
      const candidateText = (qtyPrefix?.[2] || qtyInline?.[2] || qtyVerb?.[2] || line)
        .split(/\s+[—–-]\s+R\$/i)[0]
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .trim();
      matched = findBestCatalogProduct(candidateText, activeProducts);
    }

    if (matched) {
      pushMatchedItem(matched, qty);
    }
  }

  if (itemsBySku.size === 0) {
    const wholeMatch = findBestCatalogProduct(messageText, activeProducts);
    if (wholeMatch) {
      const inlineQty = String(messageText || '').match(
        /\b(\d+)\s*(?:[x×]|unidades?|un\b|kits?|pe[çc]as?)\b/i,
      );
      pushMatchedItem(wholeMatch, inlineQty ? Number(inlineQty[1]) : 1);
    }
  }

  return Array.from(itemsBySku.values());
}
