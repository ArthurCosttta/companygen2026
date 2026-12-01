import { normalizeText } from './normalize-text.mjs';

export function composeUtilityReply({ messageText = '', profile = {} }) {
  const query = normalizeText(messageText);
  const brl = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
  if (/\b(cupom|desconto|promocao)\b/.test(query)) {
    const coupon = (Array.isArray(profile?.coupons) ? profile.coupons : []).find((entry) => entry?.active !== false && String(entry?.code || '').trim());
    return coupon
      ? `O cupom ativo é ${coupon.code}${Number(coupon.discountPercent) > 0 ? `, com ${Number(coupon.discountPercent)}% de desconto` : ''}. A equipe confirma as condições no pedido.`
      : 'Não tenho um cupom ativo confirmado no momento.';
  }
  if (/\b(frete|entrega)\b/.test(query)) {
    const fee = Number(profile?.shipping?.fixedFeeCents ?? profile?.delivery?.defaultFeeCents);
    const threshold = Number(profile?.shipping?.freeShippingThresholdCents);
    const address = /\b(endereco|localizacao|onde fica)\b/.test(query) ? String(profile?.business?.address || '').trim() : '';
    if (Number.isFinite(fee) && fee >= 0) {
      return `${address ? `Nosso endereço é ${address}.\n\n` : ''}O frete configurado é ${brl(fee)}${Number.isFinite(threshold) && threshold > 0 ? `. Frete grátis a partir de ${brl(threshold)}` : ''}. Confirme o CEP para saber se atendemos sua região.`;
    }
    return 'Posso consultar o valor do frete para seu CEP. Qual é o CEP de entrega?';
  }
  if (/\b(endereco|localizacao|maps|onde fica)\b/.test(query)) {
    const address = String(profile?.business?.address || '').trim();
    return address
      ? `Nosso endereço é ${address}.\n\nMapa: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
      : 'Ainda não tenho o endereço confirmado. Posso pedir à equipe?';
  }
  if (/\b(chave pix|qual pix|pix para pagar|pagar no pix)\b/.test(query)) {
    const key = String(profile?.payment?.pixKey || profile?.delivery?.pixKey || '').trim();
    return key ? `Nossa chave Pix é: ${key}. Confirme o destinatário antes de pagar.` : 'Ainda não tenho a chave Pix confirmada. Posso pedir à equipe?';
  }
  return '';
}
