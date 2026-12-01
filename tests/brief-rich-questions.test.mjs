import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOrRepairBriefQuestionsJson } from '../shared/formula-ir/brief-questions.mjs';
import { classifyBusinessArchetype } from '../shared/formula-ir/spreadsheet-intelligence.mjs';

test('onboarding preserves all five rich question formats and business preview', () => {
  const types = ['media_upload', 'service_price_matrix', 'single_choice_cards', 'team_roster', 'multi_chips'];
  const raw = {
    schemaVersion: '2.0',
    detectedNiche: 'Clínica de Estética',
    contextSummaryPt: 'Clínica de estética com limpeza de pele e avaliação facial.',
    businessCardPreview: { titulo: 'Ficha do Negócio', pilares: ['Provas reais', 'Preços', 'Equipe'] },
    questions: types.map((type, index) => ({
      id: `q_${index + 1}`, order: index + 1, type,
      title: `Pergunta específica sobre estética ${index + 1}`,
      mapsToTarget: `onboarding.answers.q_${index + 1}`,
      ...(type === 'multi_chips' ? { options: [{ id: 'pix', label: 'Pix' }], recommendedDefault: ['Pix'] } : {}),
    })),
  };
  const direct = parseOrRepairBriefQuestionsJson(raw);
  assert.equal(direct.usedFallback, false);
  assert.deepEqual(direct.data.questions.map((q) => q.type), types);
  assert.deepEqual(direct.data.businessCardPreview.pilares, raw.businessCardPreview.pilares);
  const repaired = parseOrRepairBriefQuestionsJson({ ...raw, questions: raw.questions.map((q) => ({ ...q, order: String(q.order) })) });
  assert.equal(repaired.usedFallback, false);
  assert.deepEqual(repaired.data.questions.map((q) => q.type), types);
  assert.deepEqual(repaired.data.questions[4].recommendedDefault, ['Pix']);
  assert.deepEqual(repaired.data.businessCardPreview.pilares, raw.businessCardPreview.pilares);
});

test('estética facial continua estética mesmo quando a loja se chama clínica', () => {
  const cosmetic = classifyBusinessArchetype({ segment: 'Clínica de Estética', storeName: 'Clínica Aurora', products: [{ name: 'Limpeza de pele' }, { name: 'Avaliação facial' }] });
  const automotive = classifyBusinessArchetype({ segment: 'Estética Automotiva', storeName: 'Auto Lux', products: [{ name: 'Polimento' }] });
  const therapy = classifyBusinessArchetype({ segment: 'Fisioterapia', storeName: 'Clínica Movimento', products: [{ name: 'Sessão lombar' }] });
  assert.equal(cosmetic.archetype, 'estetica_beleza');
  assert.equal(automotive.archetype, 'estetica_automotiva');
  assert.equal(therapy.archetype, 'saude_clinica');
});
