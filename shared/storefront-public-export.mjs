/**
 * Helpers puros para garantir que o pacote público (.ZIP) jamais exponha
 * controles de upload/edição de imagem ou textos residuais do editor visual.
 */

export function sanitizePublicStorefrontHtml(html) {
  const source = String(html || '');
  if (!source) return source;
  return source
    .replace(/<div\b[^>]*class=["'][^"']*\bslot-actions\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<button\b[^>]*data-slot-action=(?:"[^"]*"|'[^']*'|[^\s>]+)[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<input\b[^>]*id=["']cg-local-slot-file["'][^>]*\/?>/gi, '')
    .replace(/data-editor-mode=["']true["']/gi, 'data-editor-mode="false"')
    .replace(/\beditor-mode\b/g, '');
}

export function rewritePublicPageLinks(html, lookupKey, extraPages = {}) {
  const allowed = new Set(['vitrine.html', ...Object.keys(extraPages).filter((name) => /^[a-z0-9_-]+\.html$/.test(name))]);
  const key = encodeURIComponent(String(lookupKey || ''));
  return String(html || '').replace(/\bhref=(['"])(?:\.\/)?([a-z0-9_-]+\.html)\1/gi, (match, quote, filename) =>
    allowed.has(filename.toLowerCase())
      ? `href=${quote}/api/public/store/${key}/page/${encodeURIComponent(filename.toLowerCase())}${quote}`
      : match);
}

export function resolveExportIndexHtml({ publicHtml, fallbackHtml }) {
  const candidate = typeof publicHtml === 'string' && publicHtml.trim() ? publicHtml : '';
  if (candidate) {
    return {
      indexHtml: sanitizePublicStorefrontHtml(candidate),
      usedPublicCg1: true,
    };
  }
  return {
    indexHtml: sanitizePublicStorefrontHtml(fallbackHtml),
    usedPublicCg1: false,
  };
}
