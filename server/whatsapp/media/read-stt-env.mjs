import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SCRIPT_DIR } from './config.mjs';

export function readDotEnvSttKeys() {
  const keys = {};
  try {
    const localEnvPath = path.resolve(process.cwd(), '.env');
    const repoEnvPath = path.resolve(SCRIPT_DIR, '..', '.env');
    const envPath = existsSync(localEnvPath) ? localEnvPath : repoEnvPath;
    if (!existsSync(envPath)) return keys;
    const raw = readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      keys[k] = v;
    }
  } catch {}
  return keys;
}
