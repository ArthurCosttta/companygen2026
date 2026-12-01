const normalized = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function isRetailPharmacy(brief) {
  return /\b(farmacia|drogaria)\b/.test(normalized(`${brief?.nichoArquitetura || ''} ${brief?.empresa?.segmento || ''}`));
}

export function summarizeGenerationContext(brief) {
  const catalogo = Array.isArray(brief?.catalogo) ? brief.catalogo : [];
  const medicine = catalogo.filter((item) => /medicamento|remedio/.test(normalized(item.categoria)) || ['mip', 'prescricao', 'desconhecido'].includes(item.classeVenda));
  const hasPhoto = (item) => /^(?:https?:\/\/|data:image\/|\/|assets\/)/i.test(String(item?.fotoRealUrl || ''));
  const categories = new Map();
  for (const item of catalogo) categories.set(item.categoria || 'Geral', (categories.get(item.categoria || 'Geral') || 0) + 1);
  return {
    niche: isRetailPharmacy(brief) ? 'farmacia_varejo' : 'outro',
    expectedArchitecture: isRetailPharmacy(brief) ? 'D_farmacia' : 'A_B_C_por_nicho',
    catalogItems: catalogo.length,
    categories: [...categories].map(([name, count]) => ({ name, count })),
    medicineItems: medicine.length,
    productPhotos: catalogo.filter(hasPhoto).length,
    medicinePhotos: medicine.filter(hasPhoto).length,
    hasLogo: Boolean(brief?.empresa?.logoUrl),
    hasStorePhoto: Boolean(brief?.empresa?.heroPhotoUrl),
    hasAddress: Boolean(brief?.empresa?.endereco),
    hasHours: Boolean(brief?.empresa?.horario),
    hasTeam: Boolean(brief?.empresa?.equipe?.length || (typeof brief?.empresa?.equipe === 'string' && brief.empresa.equipe.trim())),
    requestedPages: (brief?.paginasSolicitadas || []).map((page) => page.id),
  };
}

export function assessGenerationReadiness(brief) {
  const context = summarizeGenerationContext(brief);
  const issues = [];
  const warnings = [];
  if (!String(brief?.empresa?.nome || '').trim()) {
    issues.push({ code: 'STORE_NAME_MISSING', message: 'Informe o nome da loja antes de gerar.' });
  }
  if (!context.catalogItems) {
    issues.push({ code: 'CATALOG_EMPTY', message: 'Informe pelo menos 1 item no catálogo antes de gerar.' });
  }
  if (context.niche === 'farmacia_varejo') {
    if (!context.medicineItems) warnings.push({ code: 'PHARMACY_WITHOUT_MEDICINES', message: 'Nenhum medicamento identificado explicitamente; usando layout de catálogo geral/farmácia.' });
    if (context.productPhotos < Math.ceil(context.catalogItems * 0.8)) warnings.push({ code: 'PHARMACY_PRODUCT_PHOTOS_LOW', message: `Fotos em ${context.productPhotos}/${context.catalogItems} produtos; itens sem foto usarão cards tipográficos.` });
    if (context.medicinePhotos < context.medicineItems) warnings.push({ code: 'PHARMACY_MEDICINE_PHOTOS_MISSING', message: `Fotos em ${context.medicinePhotos}/${context.medicineItems} medicamentos; itens sem foto usarão cards tipográficos.` });
    if (!context.hasLogo) warnings.push({ code: 'PHARMACY_LOGO_MISSING', message: 'Sem marca enviada; usando monograma tipográfico da loja.' });
  }
  return { ok: issues.length === 0, context, issues, warnings };
}

export function assessGeneratedStorefront(html, brief) {
  const context = summarizeGenerationContext(brief);
  const source = String(html || '');
  const issues = [];
  if (context.niche === 'farmacia_varejo') {
    if (/\.grain\s*\{|class=["'][^"']*\bgrain\b|class=["'][^"']*\bhero-word\b|min-height\s*:\s*100vh/i.test(source)) issues.push({ code: 'PHARMACY_CLINIC_EDITORIAL_LAYOUT', message: 'A página reutilizou o hero escuro/editorial de clínica em vez de uma vitrine de farmácia.' });
    const executable = [...source.matchAll(/<script\b(?![^>]*type=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]).join('\n');
    if (context.productPhotos > 0 && (!/fotoRealUrl/.test(executable) || !/(?:<img\b|createElement\s*\(\s*["']img["']|\.src\s*=)/i.test(executable))) issues.push({ code: 'PHARMACY_PRODUCT_IMAGES_NOT_RENDERED', message: 'A vitrine não renderiza fotos de embalagens por SKU.' });
    if (!/type=["']search["']|aria-label=["'][^"']*[Bb]usca|placeholder=["'][^"']*[Bb]usca/i.test(source)) issues.push({ code: 'PHARMACY_SEARCH_MISSING', message: 'A busca de produtos precisa estar explícita.' });
    if (!/data-cg-catalog-root/.test(source)) issues.push({ code: 'PHARMACY_CATALOG_ROOT_MISSING', message: 'Falta uma prateleira dinâmica alimentada pelo catálogo.' });
  }
  return { ok: issues.length === 0, issues, visualReviewRequired: true };
}
