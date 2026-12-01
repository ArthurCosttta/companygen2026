import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildDeterministicSofiaReply,
  classifyAndRespondWithLocalAi,
} from '../../server/whatsapp/core/index.mjs';
import { compileGlmV4DesignSystem } from '../../server/storefront/cg-v4-engine.mjs';
import { compileCg1Storefront, handleCg1CompilerRoutes } from '../../server/storefront/cg1-compiler-routes.mjs';
import { buildWebviewImageExtractScript, buildWebviewAudioExtractScript } from '../../shared/whatsapp-webview/index.mjs';
import { DEFAULT_STT_TIMEOUT_MS } from '../../server/whatsapp/media/config.mjs';

test('WPP STT timeout accommodates local Faster-Whisper CPU startup and extraction scripts include fallbacks', () => {
  assert.ok(DEFAULT_STT_TIMEOUT_MS >= 20000);
  const imgScript = buildWebviewImageExtractScript({ msgKey: 'k1' });
  assert.match(imgScript, /whatsapp/);
  assert.match(imgScript, /canvasEl/);
  const audioScript = buildWebviewAudioExtractScript({ msgKey: 'a1' });
  assert.match(audioScript, /getAudioSrc/);
});

test('WPP reply sanitizes Meu numero: and preserves adaptive thread memory & token usage telemetry', async () => {
  const prevKey = process.env.GLM_API_KEY;
  process.env.GLM_API_KEY = 'test-glm-key';
  try {
    const profile = {
      business: { name: 'Alexandre Variedades', segment: 'Variedades', hours: 'Seg a Sáb · 09h às 19h' },
      agent: { name: 'Atendente da Loja', tone: 'proximo' },
      catalog: {
        products: [
          { id: 'p1', sku: 'CAP-01', name: 'Capinha Silicone iPhone', category: 'Celular', priceCents: 3500, stock: 8, active: true },
          { id: 'p2', sku: 'CAR-02', name: 'Carregador Turbo USB-C', category: 'Celular', priceCents: 6500, stock: 5, active: true },
        ],
      },
    };

    let capturedSystemPrompt = '';
    let capturedMessages = [];
    const fakeFetch = async (_url, opts) => {
      const body = JSON.parse(String(opts?.body || '{}'));
      capturedMessages = body.messages || [];
      capturedSystemPrompt = String(capturedMessages[0]?.content || '');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          usage: { prompt_tokens: 412, completion_tokens: 48, total_tokens: 460 },
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({ t: 'T01', i: 'OUTRO', p: [0], s: {} }),
              },
            },
          ],
        }),
      };
    };

    const out = await classifyAndRespondWithLocalAi({
      messageText: 'Oi, quero ver carregadores',
      customerName: 'Meu numero:',
      customerPhone: '5511999998888',
      threadKey: 'wv:self-chat',
      isSelfChat: true,
      threadMemory: {
        discussedSkus: ['Capinha Silicone iPhone'],
        lastQuestion: 'Tem capinha?',
        turnCount: 2,
      },
      historyMessages: [
        {
          sender: 'customer',
          customerName: 'Meu numero:',
          customerJid: 'wv:meu-numero',
          threadKey: 'wv:meu-numero',
          isSelfChat: true,
          text: 'Tem capinha de celular?',
        },
        {
          sender: 'sofia',
          customerName: 'Meu numero:',
          customerJid: 'wv:meu-numero',
          threadKey: 'wv:meu-numero',
          isSelfChat: true,
          text: 'Temos Capinha Silicone iPhone por R$ 35,00!',
        },
      ],
      profile,
      skipOllama: false,
      fetchImpl: fakeFetch,
    });

    assert.doesNotMatch(out.replyText, /Meu numero/i);
    assert.match(out.replyText, /Alexandre Variedades/);
    assert.match(capturedSystemPrompt, /MEMÓRIA ATIVA/);
    assert.ok(capturedMessages.some((m) => m.role === 'user' && /capinha/i.test(m.content)));
    assert.equal(out.tokenUsage?.totalTokens, 460);
    assert.equal(out.tokenUsage?.estimated, false);

    const det = buildDeterministicSofiaReply({
      classification: { intent: 'GENERAL_QUESTION', itemsDetected: [] },
      profile,
      customerName: 'Meu numero:!',
      products: profile.catalog.products,
    });
    assert.doesNotMatch(det, /Meu numero/i);
  } finally {
    if (prevKey === undefined) delete process.env.GLM_API_KEY;
    else process.env.GLM_API_KEY = prevKey;
  }
});

test('CG1 Vitrine renders all extra subpages with matching normalized route IDs and syncs uploaded product images', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cg-vitrine-sync-'));
  try {
    const profile = {
      business: { name: 'Loja Teste', segment: 'Presentes' },
      brand: { primaryColor: '#09090B', accentColor: '#2563EB' },
      catalog: {
        products: [
          {
            id: 'prod_1',
            sku: 'KIT-NATAL',
            name: 'Kit Natal Especial',
            category: 'Natal',
            priceCents: 9900,
            stock: 10,
            active: true,
            approvedAsset: true,
            imageUrl: '',
          },
        ],
      },
    };
    await writeFile(path.join(dir, 'profile.json'), JSON.stringify({ revision: 1, data: profile }));

    const hex64a = 'a'.repeat(64);
    const hex64b = 'b'.repeat(64);
    const compiled = await compileCg1Storefront({
      storeId: 'store_test',
      approvedBrief: {
        schemaVersion: 'cg/1.0',
        storeId: 'store_test',
        catalogRevision: hex64a,
        briefRevision: hex64b,
        proposal: {
          brandDNA: { accent: '#2563EB', surface: '#FFFFFF', ink: '#0F172A' },
          pages: [
            { id: 'home', title: 'Principal' },
            { id: 'Especial de Natal', title: 'Especial de Natal' },
            { id: 'Monte seu Kit', title: 'Monte seu Kit' },
            { id: 'Guia Técnico', title: 'Guia Técnico' },
            { id: 'Combos VIP', title: 'Combos VIP' },
          ],
        },
        approval: {
          authorizedPageIds: ['home', 'Especial de Natal', 'Monte seu Kit', 'Guia Técnico', 'Combos VIP'],
        },
      },
      profile,
      skipGlm: true,
      directory: dir,
      atomicWriteJson: async (p, d) => writeFile(p, JSON.stringify(d, null, 2)),
    });

    assert.equal(compiled.stateDoc.pages.length, 5);
    for (const pg of compiled.stateDoc.pages) {
      assert.ok(
        compiled.stateDoc.htmlEditor.includes(`data-page-view="${pg.slug}"`) ||
          compiled.stateDoc.htmlEditor.includes(`data-cg-page="${pg.slug}"`),
        `Missing subpage markup for ${pg.slug}`,
      );
    }

    const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    let responsePayload = null;
    const handled = await handleCg1CompilerRoutes(
      {
        method: 'POST',
        url: '/api/workspace/cg1/upload-slot',
        headers: {},
      },
      { headersSent: false },
      {
        root: dir,
        user: { id: 'store_test' },
        directory: dir,
        readJson: async () => ({ placementId: 'slot_prod_KIT-NATAL', dataUrl: TINY_PNG }),
        send: (_res, status, data) => {
          assert.equal(status, 200);
          responsePayload = data;
          return true;
        },
        ApiError: class extends Error { constructor(s, m) { super(m); this.status = s; } },
        loadProfileState: async () => ({ current: JSON.parse(await readFile(path.join(dir, 'profile.json'), 'utf8')) }),
        readJsonFile: async (p, fb) => readFile(p, 'utf8').then((s) => JSON.parse(s)).catch(() => fb),
        atomicWriteJson: async (p, d) => writeFile(p, JSON.stringify(d, null, 2)),
        fetchImpl: fetch,
      },
    );

    assert.equal(handled, true);
    const syncedImg = responsePayload?.profile?.catalog?.products?.[0]?.imageUrl || '';
    assert.ok(
      syncedImg === TINY_PNG || syncedImg.startsWith('/api/store-molde/store_test/assets/'),
      `Unexpected synced image URL: ${syncedImg}`,
    );
    assert.ok(responsePayload?.stateDoc?.htmlPublic?.includes(syncedImg));

    const directV4 = compileGlmV4DesignSystem({
      storeName: 'Loja Teste',
      catalogProducts: profile.catalog.products,
      extraPages: [{ id: 'Combos VIP', label: 'Combos VIP' }],
      mode: 'editor',
    });
    assert.ok(directV4.html.includes('data-page-view="combos-vip"'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
