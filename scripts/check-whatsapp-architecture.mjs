import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const deleted = [
  'server/whatsapp/engine.mjs',
  'server/whatsapp/library.mjs',
  'server/media-transcribe.mjs',
  'shared/whatsapp-webview-script.mjs',
  'server/ai-sofia-local.mjs',
];
const importSuffix = ['/whatsapp/engine.mjs', '/whatsapp/library.mjs', '/media-transcribe.mjs', '/whatsapp-webview-script.mjs', '/ai-sofia-local.mjs'];
const active = [
  'server/workspace.mjs', 'server/whatsapp/core/index.mjs', 'server/whatsapp/core/handle-whatsapp-ai-routes.mjs', 'server/lib/store-pipeline-routes.mjs',
  'desktop/main.mjs', 'shared/whatsapp-webview/index.mjs',
];
const errors = deleted.filter((file) => existsSync(path.join(root, file))).map((file) => `Arquivo antigo voltou: ${file}`);
for (const file of active) {
  const text = readFileSync(path.join(root, file), 'utf8');
  for (let i = 0; i < deleted.length; i += 1) if (text.includes(importSuffix[i])) errors.push(`${file} ainda referencia ${deleted[i]}`);
}
const server = readFileSync(path.join(root, 'server/whatsapp/core/handle-whatsapp-ai-routes.mjs'), 'utf8');
if (server.includes("pathname === '/api/whatsapp/ai/templates'")) errors.push('Rota duplicada de templates voltou');
if (server.includes("pathname === '/api/whatsapp/ai/classify-and-draft'")) errors.push('Alias antigo de respostas voltou');
if (errors.length) { process.stderr.write(`${errors.join('\n')}\n`); process.exitCode = 1; }
else process.stdout.write('Arquitetura WhatsApp: arquivos e rotas antigos ausentes.\n');
