import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createWorkspaceApi } from '../server/workspace.mjs';

process.env.CG_PERSISTENCE = 'local';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.join(repo, 'scratch', 'thirteen-new-profiles');
const assignments = JSON.parse(await readFile(path.join(root, 'code-assignment.json'), 'utf8')).assignments;
const api = createWorkspaceApi({ root: path.join(os.homedir(), '.companygen', 'workspaces'), fetch: globalThis.fetch });
const server = http.createServer((req, res) => { void api.handler(req, res, () => res.writeHead(404).end()); });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const results = [];
try {
  for (const item of assignments) {
    const loginResponse = await fetch(base + '/api/access/guest-start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: item.code }) });
    const login = await loginResponse.json();
    if (!loginResponse.ok || !login.token) throw new Error(`${item.code}: código não abriu sessão (${loginResponse.status})`);
    const headers = { Authorization: `Bearer ${login.token}` };
    const [profileResponse, stateResponse] = await Promise.all([
      fetch(base + '/api/profile', { headers }),
      fetch(base + '/api/workspace/cg1/state', { headers }),
    ]);
    const [profile, state] = await Promise.all([profileResponse.json(), stateResponse.json()]);
    if (!profileResponse.ok || !stateResponse.ok) throw new Error(`${item.code}: perfil ou vitrine inacessível`);
    const stateDoc = state.stateDoc || state.storefront || null;
    const entry = {
      code: item.code, proposedProfileId: item.profileId, balance: login.balance,
      existingName: profile.profile?.business?.name || '', existingItems: profile.profile?.catalog?.products?.length || 0,
      editorialPublished: Boolean(stateDoc?.rendererMode === 'editorial_html_v18' && stateDoc?.promptHashes?.storefront && stateDoc?.htmlPublic),
      legacyArchived: Boolean(stateDoc?.legacyArchived), visibleHtmlCharacters: String(state.htmlPublic || '').length,
      accountModified: false,
    };
    results.push(entry);
    console.log(JSON.stringify(entry));
  }
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}
await writeFile(path.join(root, 'seven-code-session-check.json'), JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
