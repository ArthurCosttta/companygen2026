import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOnboardingQuestionsResponse } from '../server/lib/parse-onboarding-questions.mjs';

test('lê JSON estrito sem alterar perguntas', () => {
  const raw = JSON.stringify({ questions: [{ id: 'q_1', title: 'Qual serviço?' }] });
  const parsed = parseOnboardingQuestionsResponse(raw);
  assert.equal(parsed.mode, 'strict');
  assert.equal(parsed.data.questions[0].title, 'Qual serviço?');
});

test('recupera cerca JSON5 com vírgula final e quebra de linha literal', () => {
  const raw = '```json\n{questions: [{id: "q_1", title: "Limpeza de pele\ncom avaliação",},],}\n```';
  const parsed = parseOnboardingQuestionsResponse(raw);
  assert.equal(parsed.mode, 'repaired_json5');
  assert.equal(parsed.data.questions[0].title, 'Limpeza de pele\ncom avaliação');
});

test('erro de objeto incompleto mantém a falha explícita', () => {
  const parsed = parseOnboardingQuestionsResponse('{"questions": [');
  assert.equal(parsed.data, null);
  assert.match(parsed.error, /fechamento|recuperação/i);
});
