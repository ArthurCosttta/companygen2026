import { normalizeForMatch } from './normalize-for-match.mjs';

export function detectSourceComponent(messageText, isCheckoutFormat) {
  const norm = normalizeForMatch(messageText);
  if (/montador de kit|monte seu kit|\bkit\b/.test(norm)) {
    return 'Montador de Kits';
  }
  if (/agendar|agendamento|horario marcado|consulta|banho e tosa/.test(norm)) {
    return 'Painel de Agendamento';
  }
  if (isCheckoutFormat || /sacola|carrinho|vitrine|novo pedido/.test(norm)) {
    return 'Sacola da Vitrine';
  }
  return 'WhatsApp Direto';
}
