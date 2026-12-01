import { quickReplyCoversQuestion } from '../../whatsapp/reply-coverage.mjs';
import { interpolateQuickReply } from './interpolate-quick-reply.mjs';
import { isValidProductMediaUrl } from './is-valid-product-media-url.mjs';
import { normalizeForMatch } from './normalize-for-match.mjs';
import { findBestCatalogProduct } from './find-best-catalog-product.mjs';
import { formatCatalogPrice } from './format-catalog-price.mjs';

export function matchCustomQuickReply({
  customTemplates = [],
  messageText = '',
  hasImageAttachment = false,
  profile = {},
  customerName = '',
  products = [],
  publication = null,
  orderRef = '',
}) {
  if (hasImageAttachment || !Array.isArray(customTemplates) || customTemplates.length === 0) return null;
  const normMsg = normalizeForMatch(messageText);
  if (!normMsg) return null;
  const msgWords = new Set(normMsg.split(/\s+/).filter((w) => w.length >= 3));
  const catalogProductInMessage = findBestCatalogProduct(
    messageText, Array.isArray(products) && products.length ? products : profile?.catalog?.products || [],
    { includeOutOfStock: true },
  );
  const rawLower = String(messageText || '').toLowerCase();
  const hasCompoundIntent =
    /\b(endere[çc]o|onde fica|retirar|retirada|hor[aá]rio|abre|fecha(?:r|ndo|mento)?|pix|cart[aã]o|parcela|boleto|entrega|frete|cep|prazo|motoboy|troca|garantia|montar|monte|sacola|carrinho|fechar\s+(?:pedido|compra|no)|quero\s+\d+|comprar\s+\d+)\b/i.test(
      rawLower,
    );

  const resolveMatchedProduct = (tpl) => {
    const prodList = Array.isArray(products) && products.length > 0 ? products : profile?.catalog?.products || [];
    const byMsg = prodList.find((p) => {
      const n = normalizeForMatch(p?.name || '');
      const s = normalizeForMatch(p?.sku || p?.id || '');
      return (n.length >= 3 && normMsg.includes(n)) || (s.length >= 2 && normMsg.includes(s));
    });
    if (byMsg) return byMsg;
    const refs = Array.isArray(tpl?.skuRefs) ? tpl.skuRefs : [];
    if (refs.length > 0) {
      return prodList.find((p) => refs.includes(String(p.sku || p.id || ''))) || null;
    }
    return null;
  };

  let bestMatch = null;
  let bestScore = 0;
  for (const tpl of customTemplates) {
    const tplIdStr = String(tpl.id || '');
    const refs = Array.isArray(tpl.skuRefs) ? tpl.skuRefs.map(String) : [];
    if (catalogProductInMessage && refs.length > 0 && !refs.includes(String(catalogProductInMessage.sku || catalogProductInMessage.id || ''))) continue;
    const tplTitleNorm = normalizeForMatch(String(tpl.titulo || tpl.title || ''));
    if (
      hasCompoundIntent &&
      tplIdStr.startsWith('cg1_') &&
      !/(suporte de compra|horario|entrega)/.test(tplTitleNorm)
    ) {
      continue;
    }
    const triggers = Array.isArray(tpl.gatilhos) ? tpl.gatilhos : [];
    const matchScore = Math.max(0, ...triggers.map((rawTrigger) => {
      const cleanTrig = normalizeForMatch(rawTrigger);
      if (cleanTrig.length < 2) return 0;
      if (catalogProductInMessage && tplIdStr.startsWith('cg1_') && cleanTrig.split(/\s+/).length === 1) return 0;
      if (normMsg.includes(cleanTrig)) return cleanTrig.length + 20;
      // Também casa quando a frase-gatilho inteira está contida como maioria dos tokens (>75%) na mensagem do cliente
      const trigWords = cleanTrig.split(/\s+/).filter((w) => w.length >= 3);
      if (trigWords.length >= 2 && msgWords.size >= 2) {
        const hits = trigWords.filter((w) => msgWords.has(w)).length;
        if (hits === trigWords.length || (trigWords.length >= 3 && hits / trigWords.length >= 0.75)) {
          return cleanTrig.length;
        }
      }
      return 0;
    }));
    if (matchScore > bestScore && String(tpl.resposta || tpl.body || '').trim()) {
      const product = resolveMatchedProduct(tpl);
      if (!product && /\{(?:PRODUTO|PRECO)\}/.test(String(tpl.resposta || tpl.body || ''))) continue;
      const replyText = interpolateQuickReply(tpl.resposta || tpl.body, {
        profile, customerName, product, publication, orderRef,
      });
      if (!quickReplyCoversQuestion(messageText, replyText)) continue;
      const explicitMedia = String(tpl.mediaUrl || product?.imageUrl || '').trim();
      const validMediaUrl = isValidProductMediaUrl(explicitMedia) ? explicitMedia : '';
      bestScore = matchScore;
      bestMatch = {
        templateId: tpl.id,
        title: String(tpl.titulo || tpl.title || 'Resposta Rápida'),
        replyText,
        mediaItems: validMediaUrl
          ? [
              {
                url: validMediaUrl,
                productName: product?.name || String(tpl.titulo || tpl.title || 'Produto em destaque'),
                caption: product ? `${product.name} · ${formatCatalogPrice(product.priceCents)}` : String(tpl.titulo || tpl.title || ''),
              },
            ]
          : [],
      };
    }
  }
  return bestMatch;
}
