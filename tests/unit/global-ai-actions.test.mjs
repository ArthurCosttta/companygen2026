import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

import {
  buildGlobalAiSystemPrompt,
  GLOBAL_AI_ACTION_CATALOG,
} from '../../shared/global-ai-actions.mjs';
import { handleGlobalAiRoutes } from '../../server/ai-global-agent.mjs';

test('GLOBAL_AI_ACTION_CATALOG covers catalog, vitrine, whatsapp, and app scripts without legacy orders actions', () => {
  assert.ok(GLOBAL_AI_ACTION_CATALOG.length >= 16);
  const ids = new Set(GLOBAL_AI_ACTION_CATALOG.map((a) => a.id));
  assert.equal(ids.has('create_order'), false);
  assert.equal(ids.has('delete_all_orders'), false);
  assert.ok(ids.has('upsert_catalog_item'));
  assert.ok(ids.has('open_whatsapp_tool'));
  assert.ok(ids.has('update_whatsapp_antiban'));
  assert.ok(ids.has('toggle_theme'));
  assert.ok(ids.has('trigger_zip_download'));

  for (const act of GLOBAL_AI_ACTION_CATALOG) {
    assert.ok(act.label.length > 3);
    assert.ok(act.scriptLabel.length > 3);
    assert.ok(act.promptTemplate.length > 5);
  }

  const prompt = buildGlobalAiSystemPrompt();
  assert.ok(prompt.includes('open_whatsapp_tool'));
  assert.ok(prompt.includes('update_whatsapp_antiban'));
  assert.equal(prompt.includes('create_order'), false);
});

test('handleGlobalAiRoutes executes instant zero-token scripts for UI navigation, WhatsApp modal and audit', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-global-ai-'));
  const sent = [];

  const mockCtx = (bodyObj) => ({
    user: { id: 'test-user' },
    directory: tmpDir,
    readJson: async () => bodyObj,
    send: (_res, status, payload) => {
      sent.push({ status, payload });
      return true;
    },
    ApiError: class extends Error {
      constructor(status, message) {
        super(message);
        this.status = status;
      }
    },
    loadProfileState: async () => ({
      current: {
        data: {
          business: { name: 'Loja Teste' },
          payment: { pixKey: '' },
          whatsapp: { phoneE164: '' },
          catalog: { products: [{ id: 'p1', name: 'Item A', imageUrl: '' }] },
        },
      },
    }),
    saveProfileState: async () => {},
    readJsonFile: async (_p, fb) => fb,
    atomicWriteJson: async () => {},
  });

  await handleGlobalAiRoutes(
    { url: '/api/ai/global-command', method: 'POST' },
    {},
    mockCtx({ prompt: 'Abrir o Simulador Multimodal no WhatsApp', activeTab: 'store' }),
  );
  const simRes = sent.pop();
  assert.equal(simRes.status, 200);
  assert.equal(simRes.payload.debited, 0);
  assert.deepEqual(simRes.payload.clientEvents, [{ type: 'open-whatsapp-tool', modalId: 'simulator' }]);

  await handleGlobalAiRoutes(
    { url: '/api/ai/global-command', method: 'POST' },
    {},
    mockCtx({ prompt: 'Fazer diagnóstico completo da minha loja', activeTab: 'store' }),
  );
  const auditRes = sent.pop();
  assert.equal(auditRes.status, 200);
  assert.equal(auditRes.payload.debited, 0);
  assert.ok(auditRes.payload.assistantMessage.includes('1 item(ns) ativos'));
  assert.ok(auditRes.payload.assistantMessage.includes('Chave Pix ainda não configurada'));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
