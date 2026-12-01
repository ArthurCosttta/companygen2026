

export function catalogItemFacts(product, profile = null) {
  const type = String(product?.itemType || '').toLowerCase();
  const isService = type === 'servico_agendado' ||
    (type !== 'produto_fisico' && type !== 'produto_digital' && product?.trackStock === false) ||
    (!type && profile?.business?.businessModel === 'servicos');
  const priceCents = Number(product?.priceCents);
  const hasConfirmedPrice = Number.isInteger(priceCents) && priceCents > 0 && product?.priceConfirmed !== false;
  const description = String(product?.description || '').replace(/\s+/g, ' ').trim();
  const hasDescription = description.length > 35 &&
    !/dados de teste|texto de exemplo|placeholder|descri[cç][aã]o pendente|sujeit[oa]s? [aà] confirma[cç][aã]o/i.test(description);
  return {
    isService,
    hasConfirmedPrice,
    priceCents: hasConfirmedPrice ? priceCents : null,
    description: hasDescription ? description : '',
    stock: !isService && product?.trackStock !== false && Number.isInteger(product?.stock)
      ? product.stock : null,
  };
}
