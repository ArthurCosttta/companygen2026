import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

import { createWorkspaceApi } from '../../server/workspace.mjs';
import { issueLocalShowcaseToken } from '../../server/access-and-checkout.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

let tmpRoot;
let server;
let baseUrl;
let ownerId;
let bearerToken;
let browser;

async function atomicWriteJson(p, value) {
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, JSON.stringify(value, null, 2), 'utf8');
}

function makeProfile(storeGenerated = false) {
  return {
    onboarding: {
      fichaCompleted: storeGenerated,
      storeGenerated,
      welcomeDismissed: true,
    },
    business: {
      name: 'Loja Teste Carregador',
      segment: 'Eletrônicos',
      businessModel: 'produtos',
      whatsapp: '+5561999990001',
      hours: 'Seg a Sáb · 09h às 19h',
      address: 'Av. Central, 100',
    },
    payment: {
      pixKey: '61999990001',
      pixDiscountPercent: 5,
      acceptedMethods: ['Pix', 'Cartão'],
    },
    whatsapp: {
      connected: true,
      phoneE164: '+5561999990001',
    },
    catalog: {
      products: [
        {
          id: 'p1',
          sku: 'SKU-1',
          name: 'Fone Bluetooth Studio',
          category: 'Áudio',
          priceCents: 19900,
          stock: 10,
          active: true,
        },
        {
          id: 'p2',
          sku: 'SKU-2',
          name: 'Cabo USB-C Turbo',
          category: 'Acessórios',
          priceCents: 4990,
          stock: 20,
          active: true,
        },
      ],
    },
    publishedStore: {
      published: storeGenerated,
      publicSlug: 'loja-teste-carregador',
    },
  };
}

test.before(async () => {
  tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'cg-loader80-'));
  ownerId = '22222222-3333-4444-8555-666666666666';
  bearerToken = issueLocalShowcaseToken(ownerId, 'loader80@companygen.local');
  const ownerDir = path.join(tmpRoot, ownerId);
  await mkdir(ownerDir, { recursive: true });
  await atomicWriteJson(path.join(ownerDir, 'profile.json'), {
    revision: 1,
    data: makeProfile(true),
  });
  await atomicWriteJson(path.join(ownerDir, 'credits_ledger.json'), [
    {
      id: 'seed-loader-1',
      user_id: ownerId,
      delta: 50,
      balance_after: 50,
      operation_type: 'admin_grant',
      created_at: new Date().toISOString(),
    },
  ]);

  const api = createWorkspaceApi({ root: tmpRoot });
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
  };
  server = http.createServer((req, res) => {
    void api.handler(req, res, async () => {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname.startsWith('/api/')) {
        res.writeHead(404).end();
        return;
      }
      let file = path.resolve(DIST_DIR, `.${pathname}`);
      try {
        const st = await stat(file);
        if (st.isDirectory()) file = path.join(file, 'index.html');
      } catch {
        if (path.extname(pathname)) {
          res.writeHead(404).end();
          return;
        }
        file = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
      res.end(await readFile(file));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  if (browser) await browser.close().catch(() => {});
  if (server) {
    server.closeAllConnections?.();
    server.unref?.();
    await new Promise((resolve) => {
      const done = () => resolve();
      server.close(done);
      setTimeout(done, 300).unref();
    });
  }
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  setTimeout(() => process.exit(process.exitCode || 0), 300);
});

async function openLoggedInStudioPage(beforeGoto) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const localSession = {
    token: bearerToken,
    user: { id: ownerId, email: 'loader80@companygen.local' },
    code: 'LOADER80',
    credits: 50,
    balance: 50,
    savedAt: new Date().toISOString(),
  };
  await page.addInitScript(({ val }) => {
    const serialized = JSON.stringify(val);
    window.localStorage.setItem('cg_local_showcase_session_v1', serialized);
    window.sessionStorage.setItem('cg_local_showcase_session_v1', serialized);
  }, { val: localSession });
  await page.route('**/api/desktop/release-policy', (r) =>
    r.fulfill({ json: { minSupportedVersion: '1.0.0', latestVersion: '1.1.0', forceUpdate: false } }),
  );
  if (typeof beforeGoto === 'function') {
    await beforeGoto(page);
  }
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  return page;
}

test('[LOADER-01] Isolamento e fluidez (0 cr GLM): Barra de gerar 1 tela (+ Nova Tela) mexe suavemente até 80% sem travar a UI nem disparar PUT /api/profile redundante', async () => {
  const page = await openLoggedInStudioPage();
  let redundantPutCount = 0;
  let compileWithGlmCount = 0;
  let compileSkipGlmCount = 0;

  try {
    await page.route('**/api/profile', async (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON?.() || {};
        if (body?.profile?.storeLayout?.formulasIr) {
          redundantPutCount += 1;
        }
      }
      await route.continue();
    });

    await page.route('**/api/workspace/cg1/compile', async (route) => {
      const body = route.request().postDataJSON?.() || {};
      if (body?.skipGlm === false) compileWithGlmCount += 1;
      else compileSkipGlmCount += 1;
      await route.fulfill({
        json: {
          ok: true,
          stateDoc: {
            schemaVersion: 'cg/1.0',
            storeId: ownerId,
            baseRevision: 'rev1',
            htmlPublic: '<html><body>Vitrine</body></html>',
            htmlEditor: '<html><body>Vitrine</body></html>',
            pages: [{ id: 'home', slug: 'home', title: 'Principal' }],
          },
        },
      });
    });

    // Simula tempo de geração no backend SEM gastar nenhum crédito GLM real
    await page.route('**/api/store-molde/analyze-brief', async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.fulfill({
        json: {
          ok: true,
          creditsCharged: 0,
          questionsJson: {
            detectedNiche: 'Eletrônicos',
            recommendedCampaignTheme: 'evergreen',
            contextSummaryPt: 'Resumo teste 0 cr',
            questions: [
              {
                id: 'q_promise',
                order: 1,
                type: 'short_text_input',
                required: true,
                title: 'Qual destaque principal desta nova tela?',
                recommendedDefault: 'Entrega rápida no WhatsApp',
                mapsToTarget: 'q_hero_promise',
              },
            ],
          },
        },
      });
    });

    await page.route('**/api/store-molde/create-page', async (route) => {
      await new Promise((r) => setTimeout(r, 2600));
      await route.fulfill({
        json: {
          ok: true,
          debited: 0,
          balanceAfter: 50,
          page: { slug: 'ofertas-kits', title: 'Combos & Ofertas Especiais' },
          formulasIr: { schemaVersion: 'v9', pages: [{ slug: 'ofertas-kits', title: 'Combos & Ofertas Especiais' }], sections: [] },
        },
      });
    });

    await page.getByTestId('central-store-add-page-btn').or(page.getByTestId('editorial-add-page-btn')).first().click();
    await page.getByTestId('store-pages-expansion-modal').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('expansion-continue-btn').click();

    // Inicia medição de responsividade do event-loop (detecta travamento de main thread)
    await page.evaluate(() => {
      window.__maxFrameGapMs = 0;
      let last = performance.now();
      window.__rafRunning = true;
      const tick = (now) => {
        const gap = now - last;
        if (gap > window.__maxFrameGapMs) window.__maxFrameGapMs = gap;
        last = now;
        if (window.__rafRunning) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await page.getByTestId('expansion-generate-btn').click();
    await page.getByTestId('expansion-generating-loader').waitFor({ state: 'visible', timeout: 5000 });

    const firstPct = parseInt((await page.getByTestId('expansion-progress-pct').textContent()) || '0', 10);
    await page.waitForTimeout(800);
    const secondPct = parseInt((await page.getByTestId('expansion-progress-pct').textContent()) || '0', 10);
    assert.ok(secondPct > firstPct, `Barra de preparação deve avançar (${firstPct}% -> ${secondPct}%)`);

    // Aguarda modal de perguntas abrir e clica Criar página
    await page.getByTestId('brief-confirm-release-btn').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('brief-confirm-release-btn').click();
    await page.getByTestId('brief-generating-loader').waitFor({ state: 'visible', timeout: 5000 });

    const samples = [];
    for (let i = 0; i < 6; i += 1) {
      await page.waitForTimeout(350);
      const txt = await page.getByTestId('brief-generating-pct').textContent().catch(() => null);
      if (txt) samples.push(parseInt(txt, 10));
    }

    const maxGap = await page.evaluate(() => {
      window.__rafRunning = false;
      return window.__maxFrameGapMs;
    });

    assert.ok(samples.length >= 3, `Poucas amostras do carregador: ${JSON.stringify(samples)}`);
    assert.ok(samples[samples.length - 1] > samples[0], `Barra não avançou: ${JSON.stringify(samples)}`);
    assert.ok(samples[samples.length - 1] <= 80, `Barra passou do teto de 80% antes de concluir: ${JSON.stringify(samples)}`);
    assert.ok(samples[samples.length - 1] >= 60, `Barra avançou devagar demais rumo a 80%: ${JSON.stringify(samples)}`);
    assert.ok(maxGap < 250, `Main thread travou durante geração (gap rAF=${Math.round(maxGap)}ms)`);

    // Aguarda fechamento e valida ontologia: zero PUT /api/profile redundante e zero GLM pago
    await page.waitForTimeout(900);
    assert.equal(redundantPutCount, 0, 'Não deve reenviar formulasIr inteiro via PUT /api/profile após create-page');
    assert.equal(compileWithGlmCount, 0, 'Compilação pós create-page deve usar skipGlm=true (0 créditos)');
    assert.ok(compileSkipGlmCount >= 1);
  } finally {
    await page.close();
  }
});

test('[LOADER-02] Isolamento e fluidez (0 cr GLM): OnboardingSynthesisStage NÃO trava em 26%/48% — avança suavemente até 80% e fecha em 100%', async () => {
  let generateFullCalls = 0;
  const freshProfile = {
    onboarding: { fichaCompleted: false, storeGenerated: false, welcomeDismissed: false },
    business: { name: '', segment: '', businessModel: 'produtos', whatsapp: '' },
    payment: {},
    whatsapp: {},
    catalog: { products: [] },
    publishedStore: { published: false, publicSlug: '' },
  };
  let curProfile = freshProfile;
  let curRev = 1;
  const page = await openLoggedInStudioPage(async (p) => {
    await p.route('**/api/profile', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { revision: curRev, profile: curProfile } });
        return;
      }
      const body = route.request().postDataJSON?.() || {};
      curRev += 1;
      curProfile = body?.profile || curProfile;
      await route.fulfill({ json: { revision: curRev, ok: true, profile: curProfile } });
    });

    await p.route('**/api/store-molde/job/**', async (route) => {
      await route.fulfill({
        json: {
          ok: true,
          job: { stage: 'designing_experience', progressPct: 34, microSteps: [{ text: 'Estruturando vitrine...', stage: 'designing_experience' }] },
        },
      });
    });

    await p.route('**/api/store-molde/analyze-brief', async (route) => {
      await new Promise((r) => setTimeout(r, 1400));
      await route.fulfill({
        json: {
          ok: true,
          creditsCharged: 0,
          questionsJson: {
            detectedNiche: 'Eletrônicos',
            recommendedCampaignTheme: 'evergreen',
            contextSummaryPt: 'Resumo teste',
            questions: [
              { id: 'q1', order: 1, type: 'short_text_input', required: true, title: 'Diferencial', recommendedDefault: 'Pronta entrega', mapsToTarget: 'q_diff' },
            ],
          },
        },
      });
    });

    await p.route('**/api/onboarding/cg1-proposal', async (route) => {
      await route.fulfill({
        json: {
          ok: true,
          proposal: {
            catalogRevision: 'a'.repeat(64),
            pages: [{ id: 'home', slug: 'home', title: 'Principal', kind: 'home', mechanic: 'Vitrine principal' }],
          },
        },
      });
    });
    await p.route('**/api/onboarding/cg1-approve', async (route) => route.fulfill({ json: { ok: true } }));

    await p.route('**/api/store-molde/generate-full', async (route) => {
      generateFullCalls += 1;
      await new Promise((r) => setTimeout(r, 3200));
      await route.fulfill({
        json: {
          ok: true,
          creditsCharged: 0,
          formulasIr: {
            schemaVersion: 'v9',
            sections: [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }],
            pages: [],
          },
          imageJobs: [],
        },
      });
    });
    await p.route('**/api/workspace/cg1/compile', async (route) =>
      route.fulfill({ json: { ok: true, stateDoc: { schemaVersion: 'cg/1.0', storeId: ownerId, baseRevision: 'r1' } } }),
    );
  });

  try {
    await page.getByTestId('ignition-stage').waitFor({ state: 'visible', timeout: 10000 });

    // Seleciona nicho Eletrônicos e preenche whatsapp para avançar até etapa 4 carregador 80% -> etapa 5 -> síntese
    await page.getByTestId('ignition-niche-pill-eletronicos').click();
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('companygen:onboarding-fill', {
          detail: { businessName: 'Volt Loader', whatsapp: '61999990001', description: 'Fones e cabos' },
        }),
      );
    });
    await page.getByTestId('onboarding-step1-next').click();
    await page.getByTestId('onboarding-step2-next').click();
    await page.getByTestId('ignition-submit-btn').click();

    await page.getByTestId('ignition-loading-bar-80').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(900);
    const step4Pct = await page.getByTestId('ignition-loading-bar-80').innerText();
    assert.match(step4Pct, /[2-8]\d%/, `Loader da Etapa 4 deveria estar subindo rumo a 80%, visto: ${step4Pct}`);

    await page.getByTestId('ignition-glm-next-btn').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('ignition-glm-next-btn').click();
    await page.getByTestId('ignition-glm-next-btn').click();
    await page.getByTestId('ignition-accept-recommended-carousel-btn').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('ignition-accept-recommended-carousel-btn').click();
    await page.getByTestId('prebuild-confirm-build-btn').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('prebuild-confirm-build-btn').click();

    await page.getByTestId('synthesis-stage').waitFor({ state: 'visible', timeout: 10000 });
    const synthPcts = [];
    for (let i = 0; i < 6; i += 1) {
      await page.waitForTimeout(450);
      const txt = await page.getByTestId('synthesis-progress-pct').textContent().catch(() => null);
      if (txt) synthPcts.push(parseInt(txt, 10));
    }

    assert.ok(synthPcts.some((p) => p > 48), `Antes travava em 48% em designing_experience! Agora deve ultrapassar 48% rumo a 80%: ${JSON.stringify(synthPcts)}`);
    assert.equal(generateFullCalls, 1, 'Deve chamar /generate-full exatamente 1 vez (sem disparo duplo)');
  } finally {
    await page.close();
  }
});
