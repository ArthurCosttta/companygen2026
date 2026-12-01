import { normalizeText } from './normalize-text.mjs';

export function composeStoreHoursReply({ messageText = '', profile = {} }) {
  const query = normalizeText(messageText);
  const asksBusinessHours = /\b(horario (?:de )?(?:atendimento|funcionamento|abertura|da loja|do escritorio)|que horas (?:voces|a loja|o escritorio) (?:atendem|abrem|fecham)|quando (?:voces|a loja|o escritorio) (?:atendem|abrem|fecham)|dias (?:de )?atendimento|abre hoje|fecha que horas)\b/.test(query);
  if (!asksBusinessHours) return '';
  const hours = String(profile?.business?.hours || '').trim();
  return hours
    ? `Nosso horário de atendimento é ${hours}. Se quiser marcar uma consulta, me diga o serviço e o dia desejado.`
    : 'Ainda não tenho o horário de atendimento confirmado. Posso pedir à equipe essa informação?';
}
