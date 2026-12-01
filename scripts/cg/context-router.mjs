import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

function stripQuotes(str) {
  const s = String(str || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function parseInlineList(raw) {
  const inner = String(raw || '').trim().replace(/^\[/, '').replace(/\]$/, '');
  return inner
    .split(',')
    .map((item) => stripQuotes(item))
    .filter(Boolean);
}

/**
 * Parser determinístico sem dependências externas para .cg/context-router.yaml.
 */
export function parseContextRouterYaml(yamlText) {
  const tasks = {};
  let inTaskTypes = false;
  let currentTask = null;
  let currentListKey = null;

  for (const rawLine of String(yamlText || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = rawLine.search(/\S/);

    if (indent === 0) {
      inTaskTypes = trimmed.startsWith('task_types:');
      currentTask = null;
      currentListKey = null;
      continue;
    }
    if (!inTaskTypes) continue;

    if (indent === 2 && trimmed.endsWith(':')) {
      currentTask = trimmed.slice(0, -1).trim();
      tasks[currentTask] = {
        triggers: [],
        primary_contexts: [],
        shared_contracts: [],
        ignore_files: [],
        verify_after: [],
      };
      currentListKey = null;
      continue;
    }

    if (!currentTask) continue;

    if (indent === 4 && trimmed.includes(':')) {
      const colonIdx = trimmed.indexOf(':');
      const key = trimmed.slice(0, colonIdx).trim();
      const rest = trimmed.slice(colonIdx + 1).trim();
      if (rest.startsWith('[') && rest.endsWith(']')) {
        tasks[currentTask][key] = parseInlineList(rest);
        currentListKey = null;
      } else {
        currentListKey = key;
        if (!Array.isArray(tasks[currentTask][key])) tasks[currentTask][key] = [];
      }
      continue;
    }

    if (indent >= 6 && trimmed.startsWith('- ') && currentListKey) {
      tasks[currentTask][currentListKey].push(stripQuotes(trimmed.slice(2)));
    }
  }

  return tasks;
}

/**
 * Parser determinístico sem dependências externas para arquivos _context.yaml de container.
 */
export function parseContainerContextYaml(yamlText) {
  const doc = { container: '', domain: '', purpose: '', entrypoints: {}, verify: [] };
  let section = null;

  for (const rawLine of String(yamlText || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = rawLine.search(/\S/);

    if (indent === 0 && trimmed.includes(':')) {
      const idx = trimmed.indexOf(':');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (!val) {
        section = key;
      } else {
        section = null;
        if (key === 'container' || key === 'domain' || key === 'purpose') {
          doc[key] = stripQuotes(val);
        }
      }
      continue;
    }

    if (section === 'entrypoints' && indent >= 2 && trimmed.includes(':')) {
      const idx = trimmed.indexOf(':');
      const fileName = stripQuotes(trimmed.slice(0, idx));
      const desc = stripQuotes(trimmed.slice(idx + 1));
      if (fileName) doc.entrypoints[fileName] = desc;
    } else if (section === 'verify' && indent >= 2 && trimmed.startsWith('- ')) {
      doc.verify.push(stripQuotes(trimmed.slice(2)));
    }
  }

  return doc;
}

const SKIP_SCAN_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'data', '.firebase', 'graphify-out', 'coverage']);

export async function discoverContextFiles(rootDir) {
  const results = [];
  async function walk(relDir) {
    const absDir = relDir ? path.join(rootDir, relDir) : rootDir;
    const entries = await readdir(absDir, { withFileTypes: true }).catch(() => []);
    for (const ent of entries) {
      if (ent.isDirectory()) {
        if (SKIP_SCAN_DIRS.has(ent.name)) continue;
        await walk(relDir ? `${relDir}/${ent.name}` : ent.name);
      } else if (ent.isFile() && ent.name === '_context.yaml') {
        results.push(relDir ? `${relDir}/_context.yaml` : '_context.yaml');
      }
    }
  }
  await walk('');
  return results.sort();
}

export async function validateContextPacks(rootDir) {
  const findings = [];
  const routerPath = path.join(rootDir, '.cg', 'context-router.yaml');
  if (!existsSync(routerPath)) {
    findings.push({
      rule: 'MISSING_CONTEXT_ROUTER',
      severity: 'error',
      file: '.cg/context-router.yaml',
      reason: 'Arquivo roteador .cg/context-router.yaml ausente',
    });
    return { findings, contextCount: 0, routerTaskCount: 0 };
  }

  const routerTasks = parseContextRouterYaml(await readFile(routerPath, 'utf8'));
  for (const [taskName, cfg] of Object.entries(routerTasks)) {
    for (const target of [...(cfg.primary_contexts || []), ...(cfg.shared_contracts || [])]) {
      const absTarget = path.join(rootDir, target);
      if (!existsSync(absTarget)) {
        findings.push({
          rule: 'MISSING_ROUTER_CONTEXT_TARGET',
          severity: 'error',
          taskType: taskName,
          target,
          reason: `Contexto apontado em .cg/context-router.yaml nao existe no disco`,
        });
      }
    }
  }

  const contextFiles = await discoverContextFiles(rootDir);
  for (const relCtx of contextFiles) {
    const raw = await readFile(path.join(rootDir, relCtx), 'utf8');
    const parsed = parseContainerContextYaml(raw);
    const dirRel = path.posix.dirname(relCtx.replace(/\\/g, '/'));
    if (parsed.container && dirRel !== '.' && parsed.container !== dirRel) {
      findings.push({
        rule: 'MISMATCHED_CONTEXT_CONTAINER',
        severity: 'warn',
        file: relCtx,
        expected: dirRel,
        actual: parsed.container,
      });
    }
    for (const ep of Object.keys(parsed.entrypoints || {})) {
      const absEp = path.join(rootDir, dirRel, ep);
      if (!existsSync(absEp)) {
        findings.push({
          rule: 'MISSING_CONTEXT_ENTRYPOINT',
          severity: 'error',
          file: relCtx,
          entrypoint: `${dirRel}/${ep}`,
          reason: `Entrypoint listado em ${relCtx} nao encontrado no disco`,
        });
      }
    }
  }

  return {
    findings,
    contextCount: contextFiles.length,
    routerTaskCount: Object.keys(routerTasks).length,
  };
}

export async function resolveTaskContexts(rootDir, promptText) {
  const routerPath = path.join(rootDir, '.cg', 'context-router.yaml');
  if (!existsSync(routerPath)) {
    return { ok: false, error: 'Missing .cg/context-router.yaml', matchedTasks: [] };
  }
  const tasks = parseContextRouterYaml(await readFile(routerPath, 'utf8'));
  const q = normalizeText(promptText);
  const matched = [];

  for (const [taskName, cfg] of Object.entries(tasks)) {
    const hits = (cfg.triggers || []).filter((tr) => q.includes(normalizeText(tr)));
    if (hits.length > 0) {
      matched.push({ taskType: taskName, score: hits.length, matchedTriggers: hits, cfg });
    }
  }

  matched.sort((a, b) => b.score - a.score);
  const primarySet = new Set();
  const sharedSet = new Set();
  const ignoreSet = new Set();
  const verifySet = new Set();

  for (const m of matched) {
    for (const p of m.cfg.primary_contexts || []) primarySet.add(p);
    for (const s of m.cfg.shared_contracts || []) sharedSet.add(s);
    for (const ig of m.cfg.ignore_files || []) ignoreSet.add(ig);
    for (const v of m.cfg.verify_after || []) verifySet.add(v);
  }

  const containerSummaries = [];
  for (const ctxRel of [...primarySet, ...sharedSet]) {
    const abs = path.join(rootDir, ctxRel);
    if (!existsSync(abs)) continue;
    const parsed = parseContainerContextYaml(await readFile(abs, 'utf8'));
    containerSummaries.push({
      file: ctxRel,
      container: parsed.container,
      domain: parsed.domain,
      purpose: parsed.purpose,
      entrypoints: Object.keys(parsed.entrypoints),
    });
  }

  return {
    ok: true,
    prompt: String(promptText || ''),
    matchedTasks: matched.map((m) => ({
      taskType: m.taskType,
      matchedTriggers: m.matchedTriggers,
    })),
    primaryContexts: [...primarySet],
    sharedContracts: [...sharedSet],
    ignoreFiles: [...ignoreSet],
    verifyAfter: [...verifySet],
    containerSummaries,
  };
}
