import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyAndRespondWithLocalAi } from '../../server/whatsapp/core/index.mjs';

const profile = { business: { name: 'Escritório Exemplo', businessModel: 'servicos', hours: 'Seg a Sex, 09h às 18h' }, catalog: { products: [{ id: 'consulta', name: 'Consulta contratual', itemType: 'service', active: true }] } };

test('horário do estabelecimento usa o horário confirmado, sem consultar vagas nem modelo', async () => {
  let called = false;
  const result = await classifyAndRespondWithLocalAi({
    messageText: 'Que horas vocês atendem?', profile,
    fetchImpl: async () => { called = true; throw new Error('unexpected model call'); },
  });
  assert.match(result.replyText, /Seg a Sex, 09h às 18h/);
  assert.doesNotMatch(result.replyText, /qual servi[cç]o|qual dia/i);
  assert.equal(called, false);
});

test('horário desconhecido não vira vaga de agenda inventada', async () => {
  const result = await classifyAndRespondWithLocalAi({ messageText: 'Que horas vocês atendem?', profile: { ...profile, business: { ...profile.business, hours: '' } }, brainConfig: { workingHoursNotice: 'Seg a Sáb · 09h às 19h' }, skipOllama: true });
  assert.match(result.replyText, /não tenho o horário de atendimento confirmado/i);
});

test('pedido explícito de vaga continua no fluxo de agendamento', async () => {
  const result = await classifyAndRespondWithLocalAi({ messageText: 'Tem horário disponível para consulta contratual?', profile, skipOllama: true });
  assert.match(result.replyText, /agenda|dia|período/i);
});
