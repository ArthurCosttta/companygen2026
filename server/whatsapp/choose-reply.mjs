import { resolveItem } from './resolve-item.mjs';
import { isService } from './is-service.mjs';
import { confirmedPrice } from './confirmed-price.mjs';
import { selectLibraryMessage } from './select-library-message.mjs';
import { composeFactualReply } from './compose-factual-reply.mjs';
import { buildStoreFacts } from './build-store-facts.mjs';
import { askModel } from './ask-model.mjs';
import { formatReply } from './format-reply.mjs';
import { detectPromptInjection } from './core/detect-prompt-injection.mjs';
import { buildCatalogMedia } from './build-catalog-media.mjs';
import { composeUtilityReply } from './compose-utility-reply.mjs';
import { composeStoreHoursReply } from './compose-store-hours-reply.mjs';
import { composeLocalVisionReply } from './compose-local-vision-reply.mjs';
import { composeMenuReply } from './compose-menu-reply.mjs';
import { readVisualDescription } from './media/read-visual-description.mjs';

export async function chooseReply(input, tools) {
  const startedAt = Date.now();
  const products = tools.normalizeProducts(input.profile || {}, input.diskSkus || []);
  let classification = tools.classify({ messageText: input.messageText, products, brainConfig: input.brainConfig, profile: input.profile, source: input.source, audioFailed: input.audioFailed });
  const item = resolveItem(input.messageText, products, classification);
  if (classification.intent === 'PURCHASE_ORDER' && (!item || isService(item, input.profile) || !confirmedPrice(item))) {
    classification = { ...classification, intent: item && isService(item, input.profile) ? 'SERVICE_BOOKING' : 'PRODUCT_QUESTION', isD1Purchase: false, itemsDetected: [], totalCents: 0 };
  }
  let reply = '';
  let modelUsed = 'store-facts';
  let reason = 'factual';
  let usedQuickReply = false;
  let usedFallback = false;
  let securityBlocked = false;
  let mediaItems = [];
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimated: false, strategy: 'catalog_and_library' };
  const visualDescription = readVisualDescription(input.messageText);
  if (detectPromptInjection(input.messageText)) {
    reply = 'Posso ajudar com informações confirmadas da loja. O que você gostaria de saber?';
    reason = 'security_blocked'; usedFallback = true; securityBlocked = true; modelUsed = 'security-guard';
  } else if (input.audioFailed && !String(input.messageText || '').replace(/\[[^\]]+\]/g, '').trim()) {
    reply = 'Não consegui ouvir seu áudio. Pode repetir ou escrever a pergunta?';
    reason = 'audio_unavailable'; usedFallback = true; modelUsed = 'audio-unavailable';
  } else if (input.imageFailed && !visualDescription) {
    reply = 'Não consegui abrir sua foto. Pode enviá-la novamente?';
    reason = 'image_unavailable'; usedFallback = true; modelUsed = 'image-unavailable';
  } else if (/\[(?:document|video|sticker) do cliente\]/i.test(String(input.messageText || ''))) {
    reply = 'Recebi seu arquivo, mas ainda não consigo analisar esse formato. Pode descrever o que precisa por texto ou enviar uma foto?';
    reason = 'unsupported_media_type'; usedFallback = true; modelUsed = 'media-unavailable';
  } else if (visualDescription) {
    const localReply = composeLocalVisionReply({ messageText: input.messageText });
    if (localReply) { reply = localReply; modelUsed = 'local-vision'; reason = 'local_vision'; }
    else {
      const answer = input.skipGlm || input.skipOllama ? { ok: false, reason: 'model_skipped' } : await askModel({ ...input, images: [], facts: buildStoreFacts({ messageText: input.messageText, products, profile: input.profile, classification }) });
      if (answer.ok) { reply = answer.text; modelUsed = answer.model; reason = 'vision_text_model'; }
      else { reply = 'Recebi sua foto, mas não consegui analisá-la com segurança. Pode descrever o que quer identificar?'; modelUsed = 'vision-unavailable-fallback'; reason = answer.reason; usedFallback = true; }
      if (answer.usage) usage = { ...answer.usageSummary, totalTokens: Number(answer.usage.total_tokens || 0), estimated: false, strategy: 'vision', storeRevision: answer.storeRevision };
    }
  } else {
    const menuReply = composeMenuReply({ messageText: input.messageText, products, profile: input.profile, publication: input.publication });
    mediaItems = menuReply ? [] : buildCatalogMedia({ messageText: input.messageText, products, customerName: input.customerName });
    const library = selectLibraryMessage({ messageText: input.messageText, templates: input.customTemplates || [], products, profile: input.profile, publication: input.publication, customerName: input.customerName });
    if (menuReply) {
      reply = menuReply; modelUsed = 'menu-router'; reason = 'menu'; usedQuickReply = true;
    } else if (library && !['SERVICE_BOOKING', 'PURCHASE_ORDER'].includes(classification.intent)) {
      reply = library.replyText; mediaItems = library.mediaItems; usedQuickReply = true; modelUsed = 'approved-library'; reason = `library:${library.templateId}`;
    } else {
      const alreadySharedPhotos = (input.historyMessages || []).some((entry) => /separei \d+ fotos? do cat[aá]logo/i.test(String(entry?.text || entry?.body || '')));
      reply = composeStoreHoursReply({ messageText: input.messageText, profile: input.profile })
        || composeUtilityReply({ messageText: input.messageText, profile: input.profile })
        || (mediaItems.length ? alreadySharedPhotos
          ? `${String(input.customerName || 'Cliente').trim()}, enviei novamente as fotos do catálogo. Quer detalhes de algum item?`
          : `Separei ${mediaItems.length} ${mediaItems.length === 1 ? 'foto' : 'fotos'} do catálogo. Quer saber mais sobre algum item?` : '')
        || composeFactualReply({ messageText: input.messageText, item, products, profile: input.profile, classification, historyMessages: input.historyMessages });
      if (!reply && !input.skipGlm && !input.skipOllama) {
        const answer = await askModel({ ...input, images: [], facts: buildStoreFacts({ messageText: input.messageText, products, profile: input.profile, classification }) });
        if (answer.ok) { reply = answer.text; modelUsed = answer.model; reason = 'contextual_model'; }
        else reason = answer.reason;
        if (answer.usage) usage = { ...answer.usageSummary, totalTokens: Number(answer.usage.total_tokens || 0), estimated: false, strategy: 'contextual', storeRevision: answer.storeRevision };
      }
      if (!reply) { reply = item && isService(item, input.profile)
        ? `A ${input.profile?.business?.name || 'loja'} oferece ${item.name}, mas não tenho o escopo confirmado. Posso pedir à equipe os detalhes?`
        : 'Não tenho essa informação confirmada. Posso encaminhar sua pergunta à equipe?'; usedFallback = true; }
    }
  }
  if (!tools.verifyFinancialOutput(reply, { products, classification, profile: input.profile }).valid) {
    reply = 'Não tenho um valor confirmado para essa informação. Posso pedir à equipe os detalhes corretos?';
    usedFallback = true; modelUsed = 'catalog-integrity-guard'; reason = 'financial_claim_rejected';
  }
  reply = String(reply).replace(/\r/g, '').trim().slice(0, 1800);
  const hours = String(input.profile?.business?.hours || '').trim();
  const openStatus = hours ? tools.storeOpenNow(hours, input.nowDate || new Date()) : null;
  return {
    classification: { ...classification, suggestedReply: reply }, replyText: reply,
    replyParts: formatReply(reply), mediaItems, modelUsed, decisionReason: reason,
    usedQuickReply, usedFallback, fallbackLevel: usedFallback ? 4 : 1,
    hallucinationBlocked: modelUsed === 'catalog-integrity-guard',
    securityBlocked,
    readDelayMs: 250, typingTimeMs: 600, serverElapsedMs: Date.now() - startedAt,
    targetTotalMs: 1800, isOffHours: openStatus ? !openStatus.open : false, storeOpen: openStatus?.open,
    tokensBudgetMode: usage.strategy, tokenUsage: usage,
  };
}
