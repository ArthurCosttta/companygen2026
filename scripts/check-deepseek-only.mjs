import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const roots = ['server', 'src', 'shared', 'desktop'];
const violations = [];
for (const root of roots) {
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (['data', 'node_modules'].includes(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/\.(?:mjs|cjs|js|ts|tsx)$/.test(entry.name)) {
        const source = readFileSync(file, 'utf8');
        if (/runpod|GLM_ENDPOINT_URL|GLM_API_KEY/i.test(source)) violations.push(file);
      }
    }
  };
  visit(root);
}
if (violations.length) {
  console.error(`Provedor antigo encontrado em: ${violations.join(', ')}`);
  process.exitCode = 1;
} else console.log('Provedor único DeepSeek: nenhum caminho antigo no código ativo.');
