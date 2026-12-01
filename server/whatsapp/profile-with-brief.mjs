export function profileWithStoreBriefCatalog(profile, storeBrief) {
  if (!storeBrief?.empresa || !Array.isArray(storeBrief?.catalogo)) return profile;
  const empresa = storeBrief.empresa;
  const phoneDigits = String(empresa.whatsapp || '').replace(/\D/g, '');
  return {
    ...profile,
    _confirmedStoreBrief: true,
    business: {
      ...(profile?.business || {}), name: empresa.nome, segment: empresa.segmento,
      description: empresa.sobreALoja || '', city: empresa.cidade || '',
      address: empresa.endereco || '', googleMapsUrl: empresa.googleMapsUrl || '', hours: empresa.horario || '',
    },
    payment: {
      ...(profile?.payment || {}),
      pixDiscountPercent: storeBrief.pagamento?.aceitaPix ? Number(storeBrief.pagamento.descontoPixPercent || 0) : 0,
      acceptedMethods: [storeBrief.pagamento?.aceitaPix && 'Pix', storeBrief.pagamento?.aceitaCartao && 'Cartão', storeBrief.pagamento?.aceitaDinheiro && 'Dinheiro'].filter(Boolean),
    },
    delivery: { ...(profile?.delivery || {}), deliveryEnabled: storeBrief.entrega?.entregaHabilitada === true, pickupEnabled: storeBrief.entrega?.retiradaHabilitada === true },
    shipping: { ...(profile?.shipping || {}), pickupAvailable: storeBrief.entrega?.retiradaHabilitada === true },
    whatsapp: { ...(profile?.whatsapp || {}), ...(phoneDigits ? { phoneE164: `+${phoneDigits}` } : {}) },
    catalog: {
      ...(profile?.catalog || {}),
      products: storeBrief.catalogo.map((item) => ({
        id: String(item.sku), sku: String(item.sku), name: item.nome,
        category: item.categoria, description: item.descricao || '',
        priceCents: item.precoCentavos ?? null,
        priceStatus: Number.isInteger(item.precoCentavos) ? 'confirmed' : 'unknown',
        stock: item.estoque ?? null, variation: Array.isArray(item.variacoes) ? item.variacoes.join(' / ') : '',
        imageUrl: item.fotoRealUrl || '', active: true,
      })),
    },
  };
}
