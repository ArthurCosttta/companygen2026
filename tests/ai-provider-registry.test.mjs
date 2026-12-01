import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';

test('nova IA é cifrada em disco e só aparece no seletor após conexão testada', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'companygen-ai-provider-'));
  const previous = process.env.CG_AI_CONFIG_DIR;
  process.env.CG_AI_CONFIG_DIR = root;
  try {
    const registry = await import(`../server/lib/ai-provider-registry.mjs?qa=${Date.now()}`);
    const fakeFetch = async (_url, request) => {
      assert.match(request.headers.Authorization, /Bearer segredo-de-teste/);
      assert.equal(JSON.parse(request.body).model, 'modelo-teste');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const probe = await registry.probeAiProvider({ baseUrl: 'https://api.example.test/v1', apiKey: 'segredo-de-teste', model: 'modelo-teste' }, fakeFetch);
    assert.equal(probe.ok, true);
    registry.addAiProvider({ id: 'teste_ia', name: 'IA de Teste', baseUrl: 'https://api.example.test/v1', apiKey: 'segredo-de-teste', defaultModel: 'modelo-teste' });
    const file = await readFile(path.join(root, 'providers.json'), 'utf8');
    assert.doesNotMatch(file, /segredo-de-teste/);
    assert.equal(registry.resolveAiProvider('teste_ia').apiKey, 'segredo-de-teste');
    assert.ok(registry.listAiProviders().some((row) => row.id === 'teste_ia' && row.configured));
  } finally {
    if (previous === undefined) delete process.env.CG_AI_CONFIG_DIR;
    else process.env.CG_AI_CONFIG_DIR = previous;
    const resolved = path.resolve(root);
    if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)) throw new Error('Pasta de teste fora do diretório temporário.');
    await rm(resolved, { recursive: true, force: true });
  }
});
