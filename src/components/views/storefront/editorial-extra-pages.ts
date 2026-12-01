import type { CgStorefrontCompiledState } from '@/hooks/useCgStorefrontCompiler';

const fixedFiles: Record<string, string> = {
  campanha_natal_presente: 'campanha-natal.html',
  combo_vip_upsell: 'combo-vip-upsell.html',
  oferta_entrada_downsell: 'oferta-entrada-downsell.html',
};

export function listEditorialExtraPages(state: CgStorefrontCompiledState | null | undefined) {
  const requested = state?.storeBrief?.paginasSolicitadas || [];
  return Object.keys(state?.extraPages || {})
    .filter((filename) => /^[a-z0-9][a-z0-9_-]*\.html$/.test(filename))
    .map((filename) => {
      const slug = filename.slice(0, -5);
      const page = requested.find((item) => (fixedFiles[item.id] || `${item.id}.html`) === filename);
      return {
        id: page?.id || slug,
        slug,
        title: page?.titulo || slug.replaceAll('-', ' ').replace(/^./, (letter) => letter.toUpperCase()),
      };
    });
}
