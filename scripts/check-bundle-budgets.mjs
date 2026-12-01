import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const distAssetsDir = path.resolve(process.cwd(), 'dist', 'assets');
const files = readdirSync(distAssetsDir);

const woffFiles = files.filter((f) => /\.woff$/i.test(f));
if (woffFiles.length > 0) {
  console.error(`[check-budgets] Legacy .woff files present (${woffFiles.length}):`, woffFiles.slice(0, 5));
  process.exit(1);
}

const phosphorChunks = files.filter((f) => /vendor-phosphor/i.test(f));
if (phosphorChunks.length > 0) {
  console.error('[check-budgets] Deprecated vendor-phosphor chunk still present:', phosphorChunks);
  process.exit(1);
}

const entryChunk = files.find((f) => /^index-[A-Za-z0-9_-]+\.js$/i.test(f));
if (!entryChunk) {
  console.error('[check-budgets] Missing index-*.js entry chunk in dist/assets');
  process.exit(1);
}

const entryPath = path.join(distAssetsDir, entryChunk);
const rawBytes = statSync(entryPath).size;
const gzipBytes = gzipSync(readFileSync(entryPath)).length;
const motionChunk = files.find((f) => /^vendor-motion-[A-Za-z0-9_-]+\.js$/i.test(f));
const motionRawKb = motionChunk ? (statSync(path.join(distAssetsDir, motionChunk)).size / 1024).toFixed(2) : '0';
const motionGzipKb = motionChunk
  ? (gzipSync(readFileSync(path.join(distAssetsDir, motionChunk))).length / 1024).toFixed(2)
  : '0';

console.log(
  `[check-budgets] entry=${entryChunk} raw=${(rawBytes / 1024).toFixed(2)}kB gzip=${(gzipBytes / 1024).toFixed(2)}kB | vendor-motion raw=${motionRawKb}kB gzip=${motionGzipKb}kB | legacyWoff=0 | phosphor=0`,
);

if (rawBytes > 215 * 1024 || gzipBytes > 64 * 1024) {
  console.error(`[check-budgets] Entry JS exceeded budget: raw=${rawBytes} gzip=${gzipBytes}`);
  process.exit(1);
}
