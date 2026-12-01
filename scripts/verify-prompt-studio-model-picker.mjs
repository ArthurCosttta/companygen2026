import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPromptStudioHtml } from '../server/lib/prompt-studio-ui.mjs';
import { listPromptStudioData } from '../server/lib/prompt-registry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/model-picker-audit');
await mkdir(root, { recursive: true });
const studio = { ...listPromptStudioData(), providers: [
  { id: 'runpod', name: 'RunPod / GLM', defaultModel: 'zai-org/GLM-5.3', configured: true, capabilities: ['text'] },
  { id: 'ollama', name: 'IA interna (Ollama)', defaultModel: 'gemma3:4b', configured: true, capabilities: ['text'] },
  { id: 'deepseek', name: 'DeepSeek', defaultModel: 'deepseek-flash', configured: false, capabilities: ['text'] },
] };
let saved = null;
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('http://studio.test/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/prompt-studio') return route.fulfill({ status: 200, contentType: 'text/html', body: renderPromptStudioHtml() });
    if (url.pathname === '/api/pipeline/studio') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ...studio }) });
    if (url.pathname === '/api/pipeline/models/onboarding') {
      saved = route.request().postDataJSON();
      studio.stageModels.onboarding = saved;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ...studio }) });
    }
    return route.fulfill({ status: 404, body: 'Not found' });
  });
  await page.goto('http://studio.test/prompt-studio');
  await page.locator('[data-model-card="onboarding"] select').selectOption('ollama');
  const input = page.locator('[data-model-card="onboarding"] input');
  if (await input.inputValue() !== 'gemma3:4b') throw new Error('Modelo local não apareceu após selecionar IA interna.');
  await page.locator('[data-model-card="onboarding"] [data-quick-save]').click();
  if (saved?.provider !== 'ollama' || saved?.model !== 'gemma3:4b') throw new Error('Escolha não chegou à API.');
  if (errors.length) throw new Error(`Erro de console: ${errors.join('; ')}`);
  await page.screenshot({ path: path.join(root, 'prompt-studio-modelos.png'), fullPage: false });
  console.log(JSON.stringify({ cards: await page.locator('[data-model-card]').count(), saved, consoleErrors: errors.length }));
} finally {
  await browser.close();
}
