import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectPersonalizedBriefQuestions } from '../shared/formula-ir/brief-questions.mjs';

const catalog = [
  { name: 'Smartphone Galaxy S25 Ultra 512GB', category: 'Smartphones' },
  { name: 'Notebook MacBook Air M4 13" 16GB', category: 'Computadores' },
];
const question = (id, title) => ({ id, order: Number(id.slice(2)), type: 'short_text_input', title,
  helperText: 'Resposta específica para configurar a vitrine.', mapsToTarget: `section_${id}` });
const questionsJson = {
  schemaVersion: '2.0', detectedNiche: 'Eletrônicos', contextSummaryPt: 'Loja de eletrônicos com catálogo confirmado.',
  questions: [
    question('q_1', 'Você tem fotos reais do Galaxy S25 Ultra?'),
    question('q_2', 'O Notebook MacBook Air M4 está disponível?'),
    question('q_3', 'Quem responde os orçamentos no WhatsApp?'),
    question('q_4', 'Como funciona a entrega em Goiânia?'),
    question('q_5', 'Qual é a principal dúvida dos seus clientes?'),
  ],
};

test('reconhece referências inequívocas a nomes abreviados de SKUs', () => {
  const result = inspectPersonalizedBriefQuestions(questionsJson, catalog);
  assert.equal(result.ok, true);
  assert.deepEqual(result.catalogEvidence[0].matchedItems, [catalog[0].name]);
  assert.deepEqual(result.catalogEvidence[1].matchedItems, [catalog[1].name]);
});

test('continua reprovando perguntas sem vínculo com o catálogo', () => {
  const generic = { ...questionsJson, questions: questionsJson.questions.map((item) => ({ ...item, title: 'Como prefere organizar seu atendimento?' })) };
  const result = inspectPersonalizedBriefQuestions(generic, catalog);
  assert.equal(result.ok, false);
  assert.match(result.issues.join(' '), /Menos de duas perguntas/);
});
