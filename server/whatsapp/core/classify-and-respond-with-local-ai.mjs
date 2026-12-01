import { chooseReply } from '../../whatsapp/choose-reply.mjs';
import { matchCustomQuickReply } from './match-custom-quick-reply.mjs';
import { normalizeCatalogProducts } from './normalize-catalog-products.mjs';
import { classifyWhatsappMessage } from './classify-whatsapp-message.mjs';
import { isStoreOpenNow } from './is-store-open-now.mjs';
import { verifyFinancialOutput } from './verify-financial-output.mjs';

export async function classifyAndRespondWithLocalAi(input) {
  return chooseReply(input, {
    classify: classifyWhatsappMessage,
    normalizeProducts: normalizeCatalogProducts,
    matchQuickReply: matchCustomQuickReply,
    verifyFinancialOutput,
    storeOpenNow: isStoreOpenNow,
  });
}
