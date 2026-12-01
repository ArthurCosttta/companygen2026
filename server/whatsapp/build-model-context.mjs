import { createHash } from 'node:crypto';

export function buildModelContext({ profile = {}, publication = null, threadKey = '', threadMemory = null, brainConfig = {} }) {
  const products = (profile?.catalog?.products || []).filter((item) => item && item.active !== false);
  const allowed = publication?.allowedSkus?.length ? new Set(publication.allowedSkus.map(String)) : null;
  const catalog = products.filter((item) => !allowed || allowed.has(String(item.sku || item.id))).map((item) => ({
    sku: String(item.sku || item.id || ''), name: String(item.name || ''), category: String(item.category || ''),
    description: String(item.description || ''), priceCents: Number(item.priceCents || 0) > 0 ? Number(item.priceCents) : null,
    stock: item.trackStock ? item.stock ?? null : null,
    photoRef: /^https?:\/\//.test(String(item.imageUrl || '')) ? item.imageUrl : null,
  }));
  const store = { schemaVersion: 'cg-store-context/1', storeId: publication?.storeId || profile?.business?.name || '',
    publicationRevision: publication?.publicationRevision || null, brand: profile?.business || {},
    logoRef: /^https?:\/\//.test(String(profile?.brand?.logoUrl || '')) ? profile.brand.logoUrl : null,
    whatsapp: profile?.whatsapp?.phoneE164 || null,
    pages: (publication?.pages || []).map((page) => ({ title: page.title, url: page.url })), catalog };
  const revision = store.publicationRevision || createHash('sha256').update(JSON.stringify(store)).digest('hex');
  const memory = threadMemory || {};
  const session = { schemaVersion: 'cg-customer-session/1', threadKey, storeRevision: revision,
    intent: memory.lastIntent || null, lastItem: memory.lastItem || null, lastVisual: memory.lastVisual || null,
    turnCount: Number(memory.turnCount || 0), instructions: String(brainConfig?.systemPrompt || '').slice(0, 1200) };
  return { revision, storeText: JSON.stringify(store), sessionText: JSON.stringify(session) };
}
