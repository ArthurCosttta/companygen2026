import { normalizeText } from './normalize-text.mjs';
import { isService } from './is-service.mjs';

export function composeMenuReply({ messageText = '', products = [], profile = {}, publication = null } = {}) {
  const query = normalizeText(messageText);
  if (!/^(?:menu|cardapio|catalogo|vitrine|mostrar menu|mostra o menu|abrir menu|ver menu|me manda o menu|manda o menu|me mostra o catalogo|manda o catalogo|ver catalogo|lista de produtos|lista de servicos)[!?. ]*$/.test(query) &&
      !/\b(?:me manda|me mostra|quero ver|pode mandar|pode mostrar|abrir|ver)\b.{0,30}\b(?:menu|cardapio|catalogo|vitrine)\b/.test(query)) return '';
  const name = String(profile?.business?.name || 'a loja').trim();
  const url = String(publication?.pages?.[0]?.url || '').trim();
  if (url && /^https?:\/\//i.test(url)) return `Aqui está a vitrine da ${name}:\n${url}\n\nSe quiser, posso ajudar a escolher um item por aqui.`;
  const list = products.slice(0, 5);
  if (!list.length) return 'O catálogo ainda não está disponível. Posso chamar a equipe para ajudar você?';
  const label = list.some((item) => isService(item, profile)) ? 'atendimentos' : 'itens';
  return `Estes são alguns ${label} da ${name}:\n${list.map((item) => `• ${item.name}`).join('\n')}\n\nQual você quer conhecer melhor?`;
}
