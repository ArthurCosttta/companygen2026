import { StoreBriefSchema } from '../../shared/store-brief/store-brief-schema.mjs';

const CATALOG_SCRIPT = /<script\b(?=[^>]*\bid=["']cg-catalog-data["'])(?=[^>]*\btype=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/i;

export function readEditorialCatalogData(html) {
  const match = String(html || '').match(CATALOG_SCRIPT);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function patchEditorialCatalogData({ html, storeBrief, catalogo }) {
  const oldCatalog = readEditorialCatalogData(html);
  if (!oldCatalog || !/data-cg-catalog-root\b/i.test(html) || !/\bcg-catalog-data\b/.test(html)) {
    return { patched: false, reason: 'A vitrine não possui o contrato de catálogo atualizável.' };
  }
  const nextBrief = StoreBriefSchema.parse({ ...storeBrief, catalogo });
  const safeJson = JSON.stringify(nextBrief.catalogo)
    .replace(/</g, '\\u003c')
    .replace(/&/g, '\\u0026')
    .replace(/[\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const nextHtml = String(html).replace(CATALOG_SCRIPT, (tag) => tag.replace(/>([\s\S]*?)<\/script>$/i, `>${safeJson}</script>`));
  if (nextHtml === html && JSON.stringify(oldCatalog) !== JSON.stringify(nextBrief.catalogo)) return { patched: false, reason: 'O catálogo embutido não pôde ser substituído.' };
  return { patched: true, html: nextHtml, storeBrief: nextBrief, previousItems: oldCatalog.length, nextItems: nextBrief.catalogo.length };
}
