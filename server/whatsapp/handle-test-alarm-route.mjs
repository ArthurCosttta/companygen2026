import { pushStoreNotificationEvent } from './push-notification.mjs';

export async function handleTestAlarmRoute(req, res, { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson }) {
  if ((req.url || '').split('?')[0] !== '/api/whatsapp/events/test-alarm') return false;
  if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
  const body = await readJson(req, 8 * 1024).catch(() => ({}));
  const level = body?.level === 'HUMAN_ESCALATION' ? 'HUMAN_ESCALATION' : 'PURCHASE_MESSAGE_ARRIVED';
  const notification = await pushStoreNotificationEvent({
    directory, readJsonFile, atomicWriteJson, level,
    intent: level === 'HUMAN_ESCALATION' ? 'HUMAN_ESCALATION' : 'PURCHASE_ORDER',
    title: level === 'HUMAN_ESCALATION' ? 'TESTE URGENTE DE ALARME' : 'TESTE: NOVO PEDIDO NA VITRINE',
    message: 'Simulação real de alerta sonoro + notificação no celular (funciona mesmo sem WhatsApp conectado).',
    customerName: 'Teste no Celular', totalCents: 14990, sourceComponent: 'Teste de Alarme',
  });
  send(res, 201, { ok: true, notification });
  return true;
}
