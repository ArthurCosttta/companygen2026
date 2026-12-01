import { cleanWhatsappReply } from './clean-whatsapp-reply.mjs';

export function interpolateQuickReply(
  body,
  { profile = {}, customerName = '', product = null, publication = null, orderRef = '' } = {},
) {
  const storeName = String(profile?.business?.name || publication?.store?.name || 'Nossa Loja').trim();
  const pixKey = String(profile?.payment?.pixKey || '').trim() || '(consulte nossa chave Pix)';
  const safeCustomer = customerName && customerName !== 'Cliente WhatsApp' ? customerName : 'Cliente';
  const prodName = String(product?.name || 'o item mencionado').trim();
  const hasConfirmedPrice = Boolean(
    product && Number.isInteger(product.priceCents) && product.priceCents > 0 && product.priceStatus !== 'unknown',
  );
  const priceText = hasConfirmedPrice
    ? `R$ ${(product.priceCents / 100).toFixed(2).replace('.', ',')}`
    : 'sob consulta';
  const pubUrl =
    publication?.pages?.[0]?.url ||
    (profile?.publishedStore?.publicSlug
      ? `https://app.companygen.store/loja/${profile.publishedStore.publicSlug}`
      : 'nosso catálogo oficial');
  const safeOrderRef = String(orderRef || '').trim() || '(em atendimento)';

  return cleanWhatsappReply(
    String(body || '')
      .replace(/\{nome_cliente\}/gi, safeCustomer)
      .replace(/\{NOME\}/g, safeCustomer)
      .replace(/\{nome_loja\}/gi, storeName)
      .replace(/\{chave_pix\}/gi, pixKey)
      .replace(/\{PRODUTO\}/g, prodName)
      .replace(/\{PRECO\}/g, priceText)
      .replace(/\{LINK\}/g, pubUrl)
      .replace(/\{PEDIDO\}/g, safeOrderRef),
  );
}
