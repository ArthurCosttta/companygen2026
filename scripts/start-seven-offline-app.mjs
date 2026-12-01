import os from 'node:os';
import path from 'node:path';

process.env.CG_PERSISTENCE = 'local';
process.env.CG_DATA_DIR = path.join(os.homedir(), '.companygen', 'workspaces');
process.env.HOST = '127.0.0.1';
process.env.PORT = process.env.PORT || '5174';
process.env.ALLOW_LOCAL_WHISPER_ON_SERVER = '1';
process.env.CG_DISABLE_EXTERNAL_AI = '1';

const nativeFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const raw = typeof input === 'string' || input instanceof URL ? input : input?.url;
  const url = new URL(raw);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`Modo de teste: rede externa bloqueada (${url.hostname}).`);
  }
  return nativeFetch(input, init);
};

await import('../server/index.mjs');
