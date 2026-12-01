import { createHash } from 'node:crypto';
import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';

export function createWhatsappPublication({ storeId, profile }) {
  const safeId = (value) =>
    String(value || 'store')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._:-]/g, '_')
      .replace(/^[^a-zA-Z0-9]+/, '')
      .slice(0, 120) || 'store';
  const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const products = (Array.isArray(profile?.catalog?.products) ? profile.catalog.products : []).filter((item) => item && item.active !== false);
  const slug = String(profile?.publishedStore?.publicSlug || safeId(profile?.business?.name)).trim();
  const skus = products.map((item, i) => String(item.sku || item.id || `ITEM-${i + 1}`));
  const catalogRevision = hash(products.map((item, i) => [skus[i], item.name, item.description, item.priceCents, item.priceStatus, item.stock]));
  const pageUrl = `https://app.companygen.store/loja/${encodeURIComponent(slug)}`;
  const publication = {
    schemaVersion: 'cg/1.0', storeId: safeId(storeId), catalogRevision,
    publicationRevision: hash([catalogRevision, slug, profile?.business, profile?.publishedStore?.published]),
    store: {
      name: String(profile?.business?.name || 'Minha Loja'), niche: String(profile?.business?.segment || 'Comércio Local'),
      description: String(profile?.business?.description || '').trim() || null,
      phoneE164: /^\+[1-9]\d{7,14}$/.test(String(profile?.whatsapp?.phoneE164 || '')) ? profile.whatsapp.phoneE164 : null,
      location: {
        mode: profile?.business?.address ? 'physical' : 'unknown', address: profile?.business?.address || null,
        city: profile?.business?.city || null, state: profile?.business?.state || null,
        postalCode: profile?.business?.postalCode || null, country: 'BR', hours: [],
        mapsUrl: /^https:\/\//.test(String(profile?.business?.googleMapsUrl || '')) ? profile.business.googleMapsUrl : null,
        coverage: [], facadeAssetKey: 'none',
      },
      currency: 'BRL', timezone: 'America/Sao_Paulo', confirmedClaims: [], restrictions: [],
    },
    pages: [{ id: 'vitrine', title: 'Vitrine', url: pageUrl, skus }], allowedSkus: skus,
    products: products.map((item, i) => ({
      sku: skus[i], productId: safeId(item.id || skus[i]), name: String(item.name || `Item ${i + 1}`),
      categoryId: item.category ? safeId(item.category) : null, brand: null,
      description: String(item.description || '').trim() || null, attributes: [], variantLabel: item.variation || null,
      priceCents: Number.isInteger(item.priceCents) && item.priceCents >= 0 ? item.priceCents : null,
      priceStatus: Number.isInteger(item.priceCents) && item.priceCents > 0 ? 'confirmed' : 'unknown',
      stockQty: Number.isInteger(item.stock) && item.stock >= 0 ? item.stock : null,
      stockTracked: item.trackStock === true,
      coverAssetKey: 'none', galleryAssetKeys: [], sourceRefs: [{ fileId: 'profile_catalog', sheet: 'products', row: i + 1, column: 'sku' }],
    })),
    promotions: [], contactConsentPolicy: 'inbound_only',
  };
  const result = validateCg1Artifact('publication', publication);
  if (!result.ok) throw new Error(`Publicação WhatsApp inválida: ${JSON.stringify(result.errors.slice(0, 3))}`);
  return publication;
}
