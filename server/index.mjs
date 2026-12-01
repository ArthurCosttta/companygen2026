import http from 'node:http';
import path from 'node:path';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { createWorkspaceApi } from './workspace.mjs';
import { assertDeepSeekOnlyConfiguration } from './lib/prompt-registry.mjs';

// Carrega a configuração local antes de validar o único provedor permitido.
try {
  const envPath = fileURLToPath(new URL('../.env', import.meta.url));
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
} catch {}

assertDeepSeekOnlyConfiguration();

const root = process.env.COMPANYGEN_STATIC_ROOT
  ? path.resolve(process.env.COMPANYGEN_STATIC_ROOT)
  : fileURLToPath(new URL('../dist/', import.meta.url));
const api = createWorkspaceApi();
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const server = http.createServer((req, res) => {
  void api.handler(req, res, async () => {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400).end(); return; }
    if (pathname.startsWith('/api/') || /(?:^|\/)\.(?!well-known\/)/i.test(pathname)) { res.writeHead(404).end(); return; }
    const subAssetMatch = /^\/(?:l|loja)\/(?:[^/]+\/)?((?:assets|brand)\/.+|favicon\.ico|manifest\.webmanifest)$/i.exec(pathname);
    if (subAssetMatch?.[1]) pathname = `/${subAssetMatch[1]}`;
    let file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(path.resolve(root) + path.sep) && file !== path.resolve(root)) {
      res.writeHead(404).end(); return;
    }
    let fileStat;
    try {
      fileStat = await stat(file);
      if (fileStat.isDirectory()) {
        file = path.join(file, 'index.html');
        fileStat = await stat(file);
      }
    } catch {
      if (path.extname(pathname)) { res.writeHead(404).end(); return; }
      file = path.join(root, 'index.html');
      try { fileStat = await stat(file); } catch { res.writeHead(404).end(); return; }
    }
    const ext = path.extname(file).toLowerCase();
    const etag = `W/"${fileStat.size}-${Math.floor(fileStat.mtimeMs)}"`;
    const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    const compressible = ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json' || ext === '.svg';
    const isHashedAsset = pathname.startsWith('/assets/') && !file.endsWith('.html');
    const headers = {
      'Content-Type': mime[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'Referrer-Policy': 'same-origin',
      'ETag': etag,
      'Cache-Control': file.endsWith('.html')
        ? 'no-cache'
        : isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    };
    if (String(req.headers['if-none-match'] || '').trim() === etag) {
      res.writeHead(304, headers).end();
      return;
    }
    if (acceptsGzip && compressible) {
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else if (acceptsGzip && compressible) {
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(createGzip({ level: 5 }))
        .pipe(res);
    } else {
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
  }).catch(() => { if (!res.headersSent) res.writeHead(503).end(); else res.destroy(); });
});

server.listen(Number(process.env.PORT || 5174), process.env.HOST || '127.0.0.1', () => {
  console.log('CompanyGen pronto na porta ' + server.address().port);
});

function shutdown() {
  api.close();
  server.close();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
