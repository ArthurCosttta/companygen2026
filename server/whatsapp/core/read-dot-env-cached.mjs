import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let cachedDotEnv = null;

export function readDotEnvCached() {
  if (cachedDotEnv) return cachedDotEnv;
  const parsed = {};
  try {
    const localEnvPath = path.resolve(process.cwd(), '.env');
    const repoEnvPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.env');
    const envPath = existsSync(localEnvPath) ? localEnvPath : repoEnvPath;
    const raw = readFileSync(envPath, 'utf8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      parsed[k] = v;
    }
  } catch {}
  cachedDotEnv = parsed;
  return parsed;
}
