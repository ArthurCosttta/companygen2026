

export function normalizeCatalogProducts(profile, diskSkus = []) {
  const fromProfile = Array.isArray(profile?.catalog?.products) ? profile.catalog.products : [];
  const safeDisk = Array.isArray(diskSkus) ? diskSkus : [];
  const diskImageBySku = new Map(
    safeDisk
      .map((s) => [
        String(s?.sku || s?.id || '').toUpperCase(),
        String(s?.imagem || s?.fotoUrl || s?.imageUrl || ''),
      ])
      .filter(([k, v]) => k && v),
  );
  const mappedProfile = fromProfile.map((p, idx) => {
    const skuKey = String(p.sku || p.id || `SKU-${idx + 1}`).toUpperCase();
    return {
      id: String(p.id || p.sku || `prod-${idx + 1}`),
      sku: skuKey,
      name: String(p.name || p.nome || `Produto ${idx + 1}`),
      category: String(p.category || p.categoria || 'Geral'),
      description: String(p.description || p.descricao || ''),
      priceCents: p.priceCents != null && p.priceCents !== '' && Number.isFinite(Number(p.priceCents))
        ? Math.max(0, Math.round(Number(p.priceCents)))
        : p.preco != null && p.preco !== '' && Number.isFinite(Number(p.preco))
          ? Math.max(0, Math.round(Number(p.preco) * 100))
          : null,
      priceConfirmed: p.priceConfirmed !== false,
      variation: String(p.variation || p.variacao || 'Padrão'),
      stock: p.stock != null || p.estoque != null
        ? Math.max(0, Math.round(Number(p.stock ?? p.estoque)))
        : null,
      trackStock: p.trackStock !== false,
      itemType: String(p.itemType || ''),
      active: p.active !== false && p.ativo !== false,
      imageUrl: String(p.imageUrl || p.imagem || p.fotoUrl || diskImageBySku.get(skuKey) || ''),
    };
  });
  const mappedDisk = safeDisk.map((s, idx) => ({
    id: String(s.id || s.sku || `prod-${idx + 1}`),
    sku: String(s.sku || s.id || `SKU-${idx + 1}`).toUpperCase(),
    name: String(s.nome || s.name || `Produto ${idx + 1}`),
    category: String(s.categoria || s.category || 'Geral'),
    description: String(s.descricao || s.description || ''),
      priceCents: s.priceCents != null && s.priceCents !== '' && Number.isFinite(Number(s.priceCents))
      ? Math.max(0, Math.round(Number(s.priceCents)))
        : s.preco != null && s.preco !== '' && Number.isFinite(Number(s.preco))
          ? Math.max(0, Math.round(Number(s.preco) * 100))
          : null,
    priceConfirmed: s.priceConfirmed !== false,
    variation: String(s.variacao || s.variation || 'Padrão'),
    stock: s.estoque != null || s.stock != null
      ? Math.max(0, Math.round(Number(s.estoque ?? s.stock)))
      : null,
    trackStock: s.trackStock !== false,
    itemType: String(s.itemType || ''),
    active: s.ativo !== false && s.active !== false,
    imageUrl: String(s.imagem || s.fotoUrl || s.imageUrl || ''),
  }));
  if (mappedProfile.length > 0) {
    const seenSkus = new Set(mappedProfile.map((p) => p.sku));
    const extrasFromDisk = mappedDisk.filter((d) => !seenSkus.has(d.sku));
    return [...mappedProfile, ...extrasFromDisk];
  }
  return mappedDisk;
}
