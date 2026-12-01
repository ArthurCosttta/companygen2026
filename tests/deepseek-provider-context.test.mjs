import test from 'node:test';
import assert from 'node:assert/strict';
import { callGlmCompletion } from '../server/lib/store-pipeline.mjs';
import { buildModelContext } from '../server/whatsapp/build-model-context.mjs';
import { summarizeLlmUsage } from '../server/lib/llm-usage.mjs';
import { askModel } from '../server/whatsapp/ask-model.mjs';

test('DeepSeek configurado por etapa usa stream e lê uso do cache sem rede', async () => {
  const oldKey = process.env.DEEPSEEK_API_KEY;
  const oldProvider = process.env.CG_LLM_PROVIDER_STOREFRONT;
  process.env.DEEPSEEK_API_KEY = 'test-only-key';
  process.env.CG_LLM_PROVIDER_STOREFRONT = 'deepseek';
  try {
    let request;
    const fetchImpl = async (_url, init) => {
      request = JSON.parse(init.body);
      return new Response('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":null}],"usage":null}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":100,"completion_tokens":2,"prompt_cache_hit_tokens":80,"prompt_cache_miss_tokens":20}}\n\ndata: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } });
    };
    const result = await callGlmCompletion({ stage: 'storefront', systemPrompt: 'Prompt estável', userContent: 'Contexto', fetchImpl });
    assert.equal(request.model, 'deepseek-flash');
    assert.equal(request.stream, true);
    assert.equal(request.stream_options.include_usage, true);
    assert.equal(request.thinking.type, 'disabled');
    assert.equal(result.content, 'OK');
    assert.equal(result.usageSummary.cacheHitTokens, 80);
    assert.equal(result.usageSummary.cacheMissTokens, 20);
  } finally {
    if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = oldKey;
    if (oldProvider === undefined) delete process.env.CG_LLM_PROVIDER_STOREFRONT; else process.env.CG_LLM_PROVIDER_STOREFRONT = oldProvider;
  }
});

test('contexto publicado é estável por revisão e memória é isolada por cliente', () => {
  const profile = { business: { name: 'Loja A' }, catalog: { products: [{ sku: 'A1', name: 'Produto A', priceCents: 5000 }] } };
  const publication = { storeId: 'loja-a', publicationRevision: 'rev-1', allowedSkus: ['A1'], pages: [] };
  const a = buildModelContext({ profile, publication, threadKey: 'cliente-a', threadMemory: { lastIntent: 'preco' } });
  const b = buildModelContext({ profile, publication, threadKey: 'cliente-b', threadMemory: { lastIntent: 'entrega' } });
  assert.equal(a.storeText, b.storeText);
  assert.notEqual(a.sessionText, b.sessionText);
  assert.equal(a.revision, 'rev-1');
  assert.equal(summarizeLlmUsage({ prompt_tokens: 10, completion_tokens: 2, prompt_cache_hit_tokens: 8 }, 'deepseek').cacheMissTokens, 2);
});

test('Sofia envia prompt, loja publicada, sessão e pergunta nesta ordem', async () => {
  const oldKey = process.env.DEEPSEEK_API_KEY;
  const oldProvider = process.env.CG_LLM_PROVIDER_SOFIA_REPLY;
  process.env.DEEPSEEK_API_KEY = 'test-only-key';
  process.env.CG_LLM_PROVIDER_SOFIA_REPLY = 'deepseek';
  try {
    let messages;
    const result = await askModel({ messageText: 'Quanto custa este?', threadKey: 'cliente-a',
      threadMemory: { lastIntent: 'preco', lastItem: { sku: 'A1', name: 'Produto A' } },
      profile: { business: { name: 'Loja A' }, catalog: { products: [{ sku: 'A1', name: 'Produto A', priceCents: 5000 }] } },
      publication: { storeId: 'loja-a', publicationRevision: 'rev-1', allowedSkus: ['A1'] },
      fetchImpl: async (_url, init) => { messages = JSON.parse(init.body).messages;
        return new Response(JSON.stringify({ choices: [{ message: { content: 'R$ 50,00' } }],
          usage: { prompt_tokens: 100, completion_tokens: 5, prompt_cache_hit_tokens: 80, prompt_cache_miss_tokens: 20 } }),
        { headers: { 'content-type': 'application/json' } }); },
    });
    assert.equal(result.ok, true);
    assert.match(messages[1].content, /rev-1/);
    assert.match(messages[2].content, /cliente-a/);
    assert.match(messages.at(-1).content, /Quanto custa este/);
    assert.equal(result.usageSummary.prompt_cache_hit_tokens, 80);
  } finally {
    if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = oldKey;
    if (oldProvider === undefined) delete process.env.CG_LLM_PROVIDER_SOFIA_REPLY; else process.env.CG_LLM_PROVIDER_SOFIA_REPLY = oldProvider;
  }
});
