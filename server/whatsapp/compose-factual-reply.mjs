import { normalizeText } from './normalize-text.mjs';
import { isService } from './is-service.mjs';
import { confirmedPrice } from './confirmed-price.mjs';

export function composeFactualReply({ messageText, item, products = [], profile = {}, classification = {}, historyMessages = [] }) {
  const query = normalizeText(String(messageText || '')
    .replace(/\[Áudio do cliente\]:?\s*"?/gi, '')
    .replace(/\[(?:Descrição visual da foto enviada|Imagem identificada)\]:[^\n]*/gi, '')
    .replace(/\[Cliente enviou uma foto\]/gi, ''));
  const name = String(profile?.business?.name || 'a loja').trim();
  const services = products.filter((entry) => isService(entry, profile));
  if (classification.intent === 'OPT_OUT') return `Tudo bem. Você não receberá mensagens automáticas da ${name}. Se precisar, pode escrever novamente.`;
  if (classification.intent === 'HUMAN_ESCALATION') return 'Vou chamar uma pessoa da equipe para continuar seu atendimento por aqui.';
  if (/^(oi+|ola|bom dia|boa tarde|boa noite)$/.test(query)) {
    const alreadyGreeted = historyMessages.some((row) => row.sender === 'sofia' || row.role === 'assistant');
    return alreadyGreeted ? 'Oi! Como posso ajudar?' : `Oi! Você fala com a equipe da ${name}. ${services.length ? 'Qual serviço ou consulta você procura?' : 'Qual produto ou informação você procura?'}`;
  }
  if (/^(servicos|consultas|atendimentos|areas de atuacao)$/.test(query) ||
    (/\b(servicos|consultas|atendimentos|areas de atuacao)\b/.test(query) &&
      /\b(quais|qual|que|oferecem|oferece|tem|mostra|mostrar|lista|disponiveis)\b/.test(query))) {
    const list = (services.length ? services : products).slice(0, 5);
    return list.length ? `Na ${name}, você pode conhecer:\n${list.map((entry) => `• ${entry.name}`).join('\n')}\n\nQual deles você quer conhecer melhor?`
      : 'Ainda não tenho a lista de serviços confirmada. Posso pedir à equipe?';
  }
  if (item) {
    const service = isService(item, profile);
    if (classification.intent === 'PURCHASE_ORDER' && !service) {
      return `Recebi seu pedido de ${item.name}. Vou confirmar a disponibilidade e os dados para finalizar por aqui.`;
    }
    const description = String(item.description || '').replace(/Dados de teste sujeitos à confirmação antes da publicação\.?/gi, '').trim();
    const wantsPrice = /\b(preco|valor|custa|quanto|orcamento|pix)\b/.test(query);
    const wantsDetails = /\b(como funciona|o que inclui|escopo|detalhes?)\b/.test(query);
    const wantsAvailability = /\b(horario|vaga|disponivel|disponibilidade|agenda)\b/.test(query);
    if (wantsAvailability && service) return `Posso consultar a agenda para ${item.name}. Qual dia e período você prefere? A equipe confirma a disponibilidade.`;
    if (wantsDetails) {
      const details = description.length >= 30
        ? `${item.name}: ${description.slice(0, 400)}`
        : `${item.name} está no catálogo, mas a descrição de como funciona ainda não foi confirmada.`;
      if (!wantsPrice) return `${details}\n\nPosso pedir à equipe os detalhes do atendimento?`;
      const price = confirmedPrice(item)
        ? `Valor: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.priceCents / 100)}.`
        : 'O valor também não foi confirmado.';
      return `${details}\n\n${price} Posso pedir à equipe ${description.length >= 30 ? 'uma proposta correta' : 'o escopo e uma proposta correta'}?`;
    }
    if (wantsPrice) return confirmedPrice(item)
      ? `${item.name}: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.priceCents / 100)}. ${service ? 'Quer que eu consulte a agenda?' : 'Quer mais detalhes?'}`
      : `O valor de ${item.name} ainda não foi confirmado. Posso pedir à equipe uma proposta correta?`;
    if (service && /\b(agendar|marcar|reservar)\b/.test(query)) return `Posso encaminhar o agendamento de ${item.name}. Qual dia e período você prefere?`;
    if (description.length >= 30) return `${item.name}: ${description.slice(0, 400)}\n\n${service ? 'Quer consultar a agenda ou falar com a equipe?' : 'Quer confirmar disponibilidade ou preço?'}`;
    // A service name alone does not establish scope; the model may use other confirmed store context.
    return '';
  }
  if (/\b(que horas|quais horarios|horarios disponiveis|tem horario|tem vaga|agenda livre)\b/.test(query) && services.length) {
    return 'Posso consultar a agenda. Qual serviço, dia e período você procura? A equipe confirma a disponibilidade.';
  }
  return '';
}
