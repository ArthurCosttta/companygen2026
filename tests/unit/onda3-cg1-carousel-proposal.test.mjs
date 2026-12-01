import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import {
  buildThreeScreenCarouselSeed,
  evaluateCarouselCondition,
  filterVisibleCarouselQuestions,
  normalizeCarouselAnswersToCg1,
  parseBrlToCents,
} from '../../shared/formula-ir/brief-questions.mjs';
import {
  buildCg1BriefInput,
  compileIntentProposal,
  approveProposalBrief,
} from '../../server/cg1-intent-pipeline.mjs';
import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';

test('parseBrlToCents converts R$ inputs accurately to integer centavos', () => {
  assert.equal(parseBrlToCents('R$ 49,90'), 4990);
  assert.equal(parseBrlToCents('1.299,00'), 129900);
  assert.equal(parseBrlToCents('0'), 0);
  assert.equal(parseBrlToCents(''), null);
});

test('3-screen x 5-question carousel seed handles conditional questions dynamically', () => {
  const catalogDoc = {
    products: [
      { sku: 'CAD-001', name: 'Caderno Pontilhado A5', categoryId: 'cadernos', priceCents: 4990, priceStatus: 'confirmed' },
    ],
    promotions: [],
  };
  const { screens, context } = buildThreeScreenCarouselSeed({
    catalogDoc,
    profile: { business: { name: 'Papelaria Horizonte', address: 'Savassi, BH' } },
  });

  assert.equal(screens.length, 3);
  for (const s of screens) {
    assert.ok(s.questions.length <= 5, `Screen ${s.screenNumber} has <= 5 questions`);
  }

  // Sem canal físico selecionado & 0 promoções -> oculta cg1_location e cg1_promotions
  const hiddenAnswers = { cg1_channels: ['WhatsApp direto'] };
  assert.equal(evaluateCarouselCondition('channelIncludesPhysical', hiddenAnswers, context), false);
  assert.equal(evaluateCarouselCondition('hasPromotions', hiddenAnswers, context), false);
  assert.equal(evaluateCarouselCondition('hasCatalogProducts', hiddenAnswers, context), true);

  // Ao selecionar Loja física -> cg1_location passa a aparecer imediatamente
  const physicalAnswers = { cg1_channels: ['WhatsApp direto', 'Loja física / Balcão'] };
  const filtered = filterVisibleCarouselQuestions(screens, physicalAnswers, context);
  const screen2Ids = filtered[1].visibleQuestions.map((q) => q.id);
  assert.ok(screen2Ids.includes('cg1_location'));
});

test('CG/1.0 intent compiler validates brief-input, builds 7-block proposal, and approves extra pages', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'cg1-onda3-'));
  try {
    const products = [
      { sku: '0042', name: 'Agenda Executiva 2027', category: 'papelaria', priceCents: 6990 },
      { sku: '0099', name: 'Caneta Tinteiro Fina', category: 'escrita', priceCents: 11900 },
    ];
    const normalized = normalizeCarouselAnswersToCg1(
      {
        cg1_goals: ['Receber pedidos direto no WhatsApp', 'Montar combos e kits'],
        cg1_audiences: ['Empresas e escritórios'],
        cg1_anchor_skus: ['0042', 'INVENTED_SKU'],
        cg1_budget_band: { minBrl: '50,00', maxBrl: '250,00' },
        cg1_channels: ['WhatsApp direto', 'Loja física / Balcão'],
        cg1_commerce_mode: 'cart',
        cg1_image_policy: 'on_click',
        cg1_image_rights: 'confirmed',
        cg1_page_interests: ['Natal e Presentes', 'Monte seu Kit'],
        cg1_do_not_include: 'desconto falso, frete grátis garantido',
      },
      products,
      { screen_1_intent: 'Foco em kits para escritório' },
    );

    // Anchor SKU inventado deve ser filtrado — apenas SKUs reais entram
    assert.deepEqual(normalized.anchorSkus, ['0042']);
    assert.deepEqual(normalized.budgetBandCents, { minCents: 5000, maxCents: 25000 });

    const briefInput = buildCg1BriefInput({
      storeId: 'store_papelaria_test',
      profile: {
        business: { name: 'Papelaria Lume', segment: 'Papelaria', address: 'Centro, BH' },
        whatsapp: { phoneE164: '+5531999998888' },
        catalog: { products },
      },
      idea: 'Kits de escritório e agenda personalizada para atendimento rápido no WhatsApp',
      answersRaw: normalized,
      referenceNotes: normalized.referenceNotes,
    });

    const inputCheck = validateCg1Artifact('brief-input', briefInput);
    assert.equal(inputCheck.ok, true, JSON.stringify(inputCheck.errors));

    const compiled = await compileIntentProposal({ briefInput, skipGlm: true });
    assert.equal(compiled.ok, true);
    const propCheck = validateCg1Artifact('proposal', compiled.proposal);
    assert.equal(propCheck.ok, true, JSON.stringify(propCheck.errors));

    assert.equal(compiled.proposal.pages.length, 5);
    assert.equal(compiled.proposal.presentation.extras.length, 4);
    assert.ok(compiled.proposal.presentation.understanding.length >= 1);
    assert.ok(compiled.proposal.presentation.sections.length >= 3);

    const atomicWriteJson = async (file, data) => {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(file, JSON.stringify(data, null, 2), 'utf8');
    };
    const readJsonFile = async (file, fb) => {
      try {
        return JSON.parse(await readFile(file, 'utf8'));
      } catch {
        return fb;
      }
    };

    const approved = await approveProposalBrief({
      storeId: 'store_papelaria_test',
      catalogRevision: briefInput.catalogRevision,
      proposal: compiled.proposal,
      answers: briefInput.answers,
      authorizedPageIds: ['home', 'natal', 'montador_kits'],
      directory: tmpDir,
      atomicWriteJson,
    });

    assert.equal(approved.ok, true);
    const briefCheck = validateCg1Artifact('approved-brief', approved.approvedBrief);
    assert.equal(briefCheck.ok, true, JSON.stringify(briefCheck.errors));
    assert.deepEqual(approved.approvedBrief.approval.authorizedPageIds, ['home', 'natal', 'montador_kits']);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
