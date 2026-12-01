export function sanitizePublicStorefrontHtml(html: string): string;
export function rewritePublicPageLinks(html: string, lookupKey: string, extraPages?: Record<string, unknown>): string;
export function resolveExportIndexHtml(input: {
  publicHtml?: string | null;
  fallbackHtml: string;
}): { indexHtml: string; usedPublicCg1: boolean };
