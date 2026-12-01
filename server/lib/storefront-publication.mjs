import { isValidProductionPhone } from '../sync-engine.mjs';

export function validateStorefrontPublishProfile(profile) {
  if (!isValidProductionPhone(profile?.whatsapp?.phoneE164)) {
    return 'Conecte um número de WhatsApp real antes de publicar a vitrine.';
  }
  if (!profile?.catalog?.products?.some((item) => item?.active !== false)) {
    return 'Cadastre pelo menos um item ativo antes de publicar a vitrine.';
  }
  return '';
}

export function isPublishableEditorialState(state) {
  return Boolean(
    state?.rendererMode === 'editorial_html_v18' &&
    state?.promptId === 'estacao2_editorial_html_v18' &&
    state?.promptHashes?.storefront &&
    state?.promptHashes?.whatsapp &&
    typeof state?.htmlPublic === 'string' && state.htmlPublic.trim() &&
    state?.storeBrief && state?.whatsappPack &&
    state?.staleCatalog !== true && state?.staleWhatsapp !== true,
  );
}

export function createPublishedStorefrontSnapshot({ state, profile, profileRevision, previous = null }) {
  if (!isPublishableEditorialState(state)) {
    throw new Error('Atualize a vitrine e o Pack WhatsApp antes de publicar.');
  }
  if (!profile?.business?.name || !Array.isArray(profile?.catalog?.products)) {
    throw new Error('A ficha da loja está incompleta para publicação.');
  }
  return {
    schemaVersion: 'cg/publication/1',
    publicationRevision: Math.max(0, Number(previous?.publicationRevision) || 0) + 1,
    sourceProfileRevision: Number(profileRevision) || 0,
    publishedAt: new Date().toISOString(),
    rendererMode: state.rendererMode,
    buildJobId: state.buildJobId || null,
    promptId: state.promptId,
    promptHashes: state.promptHashes,
    profile,
    htmlPublic: state.htmlPublic,
    extraPages: state.extraPages || {},
    whatsappPack: state.whatsappPack,
    storeBrief: state.storeBrief,
  };
}
