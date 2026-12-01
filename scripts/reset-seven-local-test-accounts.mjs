import { cp, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const codes = [
  'AI10-E23A-T3EL', 'AI10-DPMP-N6BF', 'AI10-T44G-A7YG', 'AI10-NSDT-MCKW',
  'AI10-V943-QHLV', 'AI10-Y8NA-6J5L', 'AI10-UWEN-CPU8',
];
const workspaceRoot = path.resolve(os.homedir(), '.companygen', 'workspaces');
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backupRoot = path.join(repoRoot, 'scratch', 'seven-account-backups', new Date().toISOString().replace(/[:.]/g, '-'));
const codesPath = path.join(workspaceRoot, '_shared_access_codes.json');
const claimsPath = path.join(workspaceRoot, '_shared_guest_claims.json');
const [allCodes, claims] = await Promise.all([
  readFile(codesPath, 'utf8').then(JSON.parse),
  readFile(claimsPath, 'utf8').then(JSON.parse),
]);
const selected = codes.map((code) => {
  const row = allCodes.find((entry) => entry.code === code);
  if (!row || row.status !== 'active' || !row.hash) throw new Error(`Código ausente ou inativo: ${code}`);
  const claim = claims[row.hash];
  if (row.emailClaimed || claim?.claimedByEmail || claim?.claimedByUserId) throw new Error(`Conta já vinculada: ${code}`);
  if (claim?.guestUserId && row.guestUserId && claim.guestUserId !== row.guestUserId) throw new Error(`IDs divergentes: ${code}`);
  const guestId = row.guestUserId || claim?.guestUserId || null;
  if (guestId && !/^[0-9a-f-]{36}$/i.test(guestId)) throw new Error(`ID inválido: ${code}`);
  const guestDir = guestId ? path.resolve(workspaceRoot, guestId) : null;
  if (guestDir && !guestDir.startsWith(`${workspaceRoot}${path.sep}`)) throw new Error(`Destino fora da área de teste: ${code}`);
  return { code, row, claim, guestId, guestDir };
});

const summary = selected.map(({ code, guestId, row }) => ({ code, previousGuestId: guestId, previousCredits: row.credits, newCredits: 300 }));
if (!process.argv.includes('--apply')) {
  console.log(JSON.stringify({ dryRun: true, workspaceRoot, backupRoot, summary }, null, 2));
  process.exit(0);
}

await mkdir(backupRoot, { recursive: true });
await Promise.all([
  cp(codesPath, path.join(backupRoot, '_shared_access_codes.json')),
  cp(claimsPath, path.join(backupRoot, '_shared_guest_claims.json')),
]);
for (const { code, guestId, guestDir } of selected) {
  if (!guestDir) continue;
  const info = await lstat(guestDir).catch(() => null);
  if (!info) continue;
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Diretório inesperado: ${code}`);
  await cp(guestDir, path.join(backupRoot, guestId), { recursive: true, errorOnExist: true, force: false });
}

for (const { row, guestDir } of selected) {
  delete claims[row.hash];
  row.credits = 300;
  row.redemptionCount = 0;
  row.status = 'active';
  delete row.guestUserId;
  delete row.emailClaimed;
  delete row.guestStartedAt;
  if (guestDir) await rm(guestDir, { recursive: true, force: true });
}
const writeAtomic = async (target, value) => {
  const temp = `${target}.seven-reset-${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2), 'utf8');
  await rename(temp, target);
};
await writeAtomic(codesPath, allCodes);
await writeAtomic(claimsPath, claims);
await writeFile(path.join(backupRoot, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ applied: true, backupRoot, summary }, null, 2));
