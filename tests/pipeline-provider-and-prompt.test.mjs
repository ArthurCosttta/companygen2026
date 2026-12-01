import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getActivePrompt, getActivePromptDescriptor } from '../server/lib/prompt-registry.mjs';
import { callGlmCompletion, generateEditorialStorefrontHtmlWithGlm } from '../server/lib/store-pipeline.mjs';
import { StoreBriefSchema } from '../shared/store-brief/store-brief-schema.mjs';

test('Prompt Studio registra o prompt HTML v18 integral', () => {
  const source = readFileSync(new URL('../server/prompts/estacao2-editorial-html-v18.txt', import.meta.url), 'utf8').trim();
  const active = getActivePrompt('estacao2_editorial_html_v18');
  assert.equal(active, source);
  assert.equal(getActivePromptDescriptor('estacao2_editorial_html_v18').hash, createHash('sha256').update(active).digest('hex'));
  assert.ok(active.includes('TRAVAS VISUAIS INEGOCIÁVEIS DA SEÇÃO 2B'));
  assert.ok(active.includes('Logo como marca principal'));
  assert.ok(active.includes('No mobile, mova busca e ações para outra linha antes de encolher a logo'));
});

test('StoreBrief v3 conserva campos que guiam arquitetura, equipe e produtos', () => {
  const parsed = StoreBriefSchema.parse({
    schemaVersion: 'cg-storebrief/3.0', nichoArquitetura: 'moda_lookbook',
    empresa: { nome: 'Atelier Teste', segmento: 'Moda', whatsapp: '5511999998888', equipe: 'Ana e Bia', registroOuProva: 'Troca grátis', heroPhotoUrl: 'https://example.com/hero.jpg' },
    mecanicaConversao: { tipo: 'malinha_em_casa', limitePecas: 4 },
    catalogo: [{ sku: 'A-1', nome: 'Vestido', precoCentavos: 23900, destaque: 'Peça âncora', tamanhos: ['P', 'M'] }],
  });
  assert.equal(parsed.nichoArquitetura, 'moda_lookbook');
  assert.equal(parsed.mecanicaConversao.limitePecas, 4);
  assert.equal(parsed.empresa.equipe, 'Ana e Bia');
  assert.deepEqual(parsed.catalogo[0].tamanhos, ['P', 'M']);
});

test('StoreBrief não inventa funcionamento, desconto ou entrega quando o lojista não informou', () => {
  const brief = StoreBriefSchema.parse({
    empresa: { nome: 'Ponte & Prado', segmento: 'Advocacia empresarial', whatsapp: '5511999999999' },
    catalogo: [{ sku: 'PP-001', nome: 'Consulta contratual', categoria: 'Consultas', precoCentavos: null }],
  });
  assert.equal(brief.empresa.horario, '');
  assert.equal(brief.dataAtualContexto, '');
  assert.equal(brief.pagamento.aceitaPix, false);
  assert.equal(brief.pagamento.descontoPixPercent, 0);
  assert.equal(brief.pagamento.aceitaCartao, false);
  assert.equal(brief.entrega.entregaHabilitada, false);
  assert.equal(brief.entrega.retiradaHabilitada, false);
  assert.equal(brief.onboarding.mecanicaPromocional, 'nenhuma_confirmada');
});

test('DeepSeek Flash usa endpoint, chave e cache usage próprios por etapa', async () => {
  const oldKey = process.env.DEEPSEEK_API_KEY;
  const oldProvider = process.env.CG_LLM_PROVIDER_STOREFRONT;
  process.env.DEEPSEEK_API_KEY = 'test-only-key';
  process.env.CG_LLM_PROVIDER_STOREFRONT = 'deepseek';
  try {
    let request;
    const result = await callGlmCompletion({
      stage: 'storefront', userId: 'lojista-1', systemPrompt: 'Teste', userContent: 'Olá',
      fetchImpl: async (url, init) => {
        request = { url, headers: init.headers, body: JSON.parse(init.body) };
        return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 100, completion_tokens: 10, prompt_cache_hit_tokens: 80 } }) };
      },
    });
    assert.equal(request.url, 'https://api.deepseek.com/chat/completions');
    assert.equal(request.headers.Authorization, 'Bearer test-only-key');
    assert.equal(request.body.model, 'deepseek-flash');
    assert.deepEqual(request.body.thinking, { type: 'disabled' });
    assert.match(request.body.user_id, /^cg_[a-f0-9]{32}$/);
    assert.equal(request.body.stream, true);
    assert.equal(request.body.stream_options.include_usage, true);
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.usage.prompt_cache_hit_tokens, 80);
  } finally {
    if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = oldKey;
    if (oldProvider === undefined) delete process.env.CG_LLM_PROVIDER_STOREFRONT; else process.env.CG_LLM_PROVIDER_STOREFRONT = oldProvider;
  }
});

test('provedor antigo não pode ser chamado nem por configuração salva', async () => {
  const oldProvider = process.env.CG_LLM_PROVIDER_ONBOARDING;
  const oldModel = process.env.CG_LLM_MODEL_ONBOARDING;
  process.env.CG_LLM_PROVIDER_ONBOARDING = 'ollama';
  process.env.CG_LLM_MODEL_ONBOARDING = 'qwen3:1.7b';
  try {
    let called = false;
    await assert.rejects(() => callGlmCompletion({
      stage: 'onboarding', systemPrompt: 'Cinco perguntas', userContent: 'Catálogo confirmado', enableThinking: false,
      fetchImpl: async () => { called = true; throw new Error('não deveria chamar'); },
    }), /Somente DeepSeek/);
    assert.equal(called, false);
  } finally {
    if (oldProvider === undefined) delete process.env.CG_LLM_PROVIDER_ONBOARDING; else process.env.CG_LLM_PROVIDER_ONBOARDING = oldProvider;
    if (oldModel === undefined) delete process.env.CG_LLM_MODEL_ONBOARDING; else process.env.CG_LLM_MODEL_ONBOARDING = oldModel;
  }
});

test('Vitrine v18 troca foto inline por token antes da chamada e restaura no HTML', async () => {
  const dataPhoto = `data:image/webp;base64,${'a'.repeat(100_000)}`;
  let sent;
  const out = await generateEditorialStorefrontHtmlWithGlm({
    validateEditorialQuality: false,
    storeBrief: {
      empresa: { nome: 'Atelier Teste', segmento: 'Moda', whatsapp: '5511999998888', heroPhotoUrl: dataPhoto },
      catalogo: [{ sku: 'A-1', nome: 'Vestido Linho', precoCentavos: 23900, fotoRealUrl: dataPhoto }],
    },
    completionFn: async (args) => {
      sent = args;
      return {
        content: '<!DOCTYPE html><html><head><style>body{color:#111}</style></head><body>Atelier Teste Vestido Linho<img src="https://assets.companygen.local/inline/hero"><script id="cg-catalog-data" type="application/json">[]</script><div data-cg-catalog-root></div><script>document.getElementById("cg-catalog-data")</script></body></html>',
        usage: { prompt_tokens: 80, completion_tokens: 60 }, model: 'test', provider: 'deepseek', elapsedMs: 1,
      };
    },
  });
  assert.ok(sent.userContent.length < 5000);
  assert.ok(!sent.userContent.includes('a'.repeat(100)));
  assert.ok(out.html.includes(dataPhoto));
  assert.equal(out.promptId, 'estacao2_editorial_html_v18');
});
