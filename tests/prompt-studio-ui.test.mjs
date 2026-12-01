import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPromptStudioHtml } from '../server/lib/prompt-studio-ui.mjs';

test('Prompt Studio entrega seletor e cadastro de IA com JavaScript válido', () => {
  const html = renderPromptStudioHtml();
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'script da tela ausente');
  assert.doesNotThrow(() => new Function(script));
  assert.match(html, /id="modelGrid"/);
  assert.match(html, /id="addProviderForm"/);
});
