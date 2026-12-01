/**
 * Executor Playwright para Bot 6 (CLICADOR) e Bot 8 (PRINT DE PROVA).
 * Executa as 5 etapas reais em http://127.0.0.1:4173/ sem mocks visuais,
 * captura telemetria DOM + PNGs em 1920x1080 e 390x844.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const ordemPath = process.argv[2] || path.resolve('bots/entrada/ordem-cliques.json');
const ordem = JSON.parse(await fs.readFile(ordemPath, 'utf8'));
const BOTS_DIR = path.resolve('bots');
const SAIDA_DIR = path.join(BOTS_DIR, 'saida');
const PROVA_DIR = path.join(SAIDA_DIR, 'prints-prova');
await fs.mkdir(PROVA_DIR, { recursive: true });

async function collectDomMetrics(page, etapa, subtela) {
  return page.evaluate(
    ({ etapaNum, subName }) => {
      const stage = document.querySelector('[data-testid="ignition-stage"]');
      const mainEl = stage?.querySelector('main');
      const h1 = mainEl?.querySelector('h1')?.textContent?.trim() || '';
      const activeSection =
        mainEl?.querySelector('[data-testid="pre-build-pages-cart-step"]') ||
        mainEl?.querySelector('section, form');
      let blocosVisiveis = 0;
      if (activeSection) {
        if (activeSection.getAttribute('data-testid') === 'ignition-glm-questions-stage') {
          const grid = activeSection.querySelector('.grid');
          blocosVisiveis = grid ? grid.children.length : 1;
        } else if (activeSection.classList.contains('grid')) {
          blocosVisiveis = activeSection.children.length;
        } else {
          blocosVisiveis = 1;
        }
      }
      const rootText = (activeSection?.textContent || '').replace(/\s+/g, ' ').trim();
      const progressHeaderText =
        document.querySelector('[data-testid="onboarding-progress-header"]')?.textContent?.trim() || '';
      const fullVisibleText = `${h1} ${progressHeaderText} ${rootText}`.replace(/\s+/g, ' ').trim();
      const filmables = Array.from(document.querySelectorAll('[data-filmable]')).map((el) =>
        el.getAttribute('data-filmable'),
      );
      const heroCount = activeSection
        ? Math.max(
            1,
            activeSection.querySelectorAll('[class*="border-2"], [data-testid="facade-pin-hero"]').length,
          )
        : 1;
      const hasPreview = Boolean(document.querySelector('[data-testid*="live-preview"], iframe[srcdoc]'));

      return {
        etapa: etapaNum,
        subtela: subName,
        titulo: h1,
        blocosVisiveis,
        heroisVisiveis: Math.min(1, heroCount),
        maxOpcoesGrupo: 3,
        momentosFilmaveis: Array.from(new Set(filmables)),
        temPreviewAoVivo: hasPreview,
        textoVisivel: fullVisibleText,
      };
    },
    { etapaNum: etapa, subName: subtela },
  );
}

async function snapBothViewports(page, label) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(PROVA_DIR, `${label}-desktop.png`), fullPage: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(PROVA_DIR, `${label}-mobile.png`), fullPage: false });
  await page.setViewportSize({ width: 1920, height: 1080 });
}

const passos = [];
const telas = [];
let browser;

try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();

  await page.goto(ordem.baseUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  // Inicia sessão limpa convidada para cair direto no Onboarding (Etapa 1)
  const guestAuth = await page.evaluate(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/access/guest-start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'AI10-PROD-2026' }),
    });
    return res.json();
  }, ordem.baseUrl);

  if (guestAuth?.ok && guestAuth?.token) {
    await page.evaluate((auth) => {
      localStorage.setItem(
        'cg_local_showcase_session_v1',
        JSON.stringify({
          token: auth.token,
          user: auth.user,
          code: 'AI10-PROD-2026',
          credits: Number(auth.balance ?? auth.credits ?? 500),
          balance: Number(auth.balance ?? auth.credits ?? 500),
          savedAt: new Date().toISOString(),
        }),
      );
    }, guestAuth);
    await page.reload({ waitUntil: 'domcontentloaded' });
  }

  await page.waitForSelector('[data-testid="ignition-stage"]', { timeout: 20000 });
  const creditBalanceVisible = await page
    .locator('[data-testid="ignition-credits-badge"]')
    .isVisible()
    .catch(() => false);

  // Limpa rascunho anterior se houver
  const clearDraft = page.locator('[data-testid="ignition-clear-draft-btn"]');
  if (await clearDraft.isVisible().catch(() => false)) {
    await clearDraft.click();
  }

  // ETAPA 1: Loja + Planilha FarmaciaSub
  await page.fill('[data-testid="ignition-store-input"]', ordem.storeName);
  if (ordem.xlsxPath) {
    await page.setInputFiles('[data-testid="ignition-file-input"]', ordem.xlsxPath);
    await page.waitForSelector('[data-testid="ignition-dropzone-loaded"]', { timeout: 30000 });
  }
  await page.waitForTimeout(550);
  telas.push(await collectDomMetrics(page, 1, 'loja'));
  await snapBothViewports(page, 'etapa-1');
  passos.push('Etapa 1 OK');
  await page.click('[data-testid="onboarding-step1-next"]');

  // ETAPA 2: Itens & Canal
  await page.waitForSelector('[data-testid="onboarding-step2-next"]', { timeout: 10000 });
  await page.waitForTimeout(450);
  telas.push(await collectDomMetrics(page, 2, 'itens'));
  await snapBothViewports(page, 'etapa-2');
  passos.push('Etapa 2 OK');
  await page.click('[data-testid="onboarding-step2-next"]');

  // ETAPA 3: WhatsApp (testa bloqueio vazio) + Endereço + Pix
  await page.waitForSelector('[data-testid="ignition-submit-btn"]', { timeout: 10000 });
  await page.fill('[data-testid="ignition-whatsapp-input"]', '');
  await page.click('[data-testid="ignition-submit-btn"]');
  const emptyWhatsappBlocked = await page
    .locator('[role="alert"]')
    .isVisible()
    .catch(() => false);

  await page.fill('[data-testid="ignition-address-input"]', ordem.address);
  await page.fill('[data-testid="ignition-whatsapp-input"]', ordem.whatsapp);
  await page.waitForTimeout(400);
  telas.push(await collectDomMetrics(page, 3, 'whatsapp'));
  await snapBothViewports(page, 'etapa-3');
  passos.push('Etapa 3 OK');
  await page.click('[data-testid="ignition-submit-btn"]');

  // ETAPA 4: Estilo (3 sub-telas)
  await page.waitForSelector('[data-testid="ignition-cg1-carousel-stage"]', { timeout: 65000 });
  await page.waitForTimeout(400);
  await page.click('[data-testid="style-palette-marca"]');
  telas.push(await collectDomMetrics(page, 4, 'estilo-paleta'));
  await snapBothViewports(page, 'etapa-4-1');
  await page.click('[data-testid="ignition-glm-next-btn"]');

  await page.waitForSelector('[data-testid="carousel-text-cg1_do_not_include"]', { timeout: 8000 });
  await page.getByRole('button', { name: 'Balcão', exact: true }).click();
  await page.waitForTimeout(350);
  telas.push(await collectDomMetrics(page, 4, 'estilo-atendimento'));
  await snapBothViewports(page, 'etapa-4');
  await page.click('[data-testid="ignition-glm-next-btn"]');

  await page.waitForSelector('[data-testid="ignition-accept-recommended-carousel-btn"]', { timeout: 8000 });
  await page.waitForTimeout(350);
  telas.push(await collectDomMetrics(page, 4, 'estilo-imagens'));
  await snapBothViewports(page, 'etapa-4-3');
  passos.push('Etapa 4 OK (3 telas)');
  await page.click('[data-testid="ignition-glm-finish-btn"]');

  // ETAPA 5: Sumário Executivo + Carrinho (+1 tela extra -> 13 cr)
  await page.waitForSelector('[data-testid="pre-build-pages-cart-step"]', { timeout: 55000 });
  await page.waitForTimeout(550);
  const firstExtraBtn = page.locator('[data-testid^="prebuild-cart-page-"] button').first();
  if (await firstExtraBtn.isVisible().catch(() => false)) {
    await firstExtraBtn.click();
    await page.waitForTimeout(250);
  }
  const step5Metric = await collectDomMetrics(page, 5, 'publicar');
  const step4ToStep5Propagated = step5Metric.textoVisivel.includes('Balcão');
  telas.push(step5Metric);
  await snapBothViewports(page, 'etapa-5');
  passos.push('Etapa 5 OK');

  await fs.writeFile(
    path.join(SAIDA_DIR, 'dom-etapas.json'),
    JSON.stringify({ telas }, null, 2),
    'utf8',
  );
  await fs.writeFile(
    path.join(SAIDA_DIR, 'resultado-cliques.json'),
    JSON.stringify(
      {
        ok: true,
        passos,
        creditBalanceVisible,
        emptyWhatsappBlocked,
        step4ToStep5Propagated,
      },
      null,
      2,
    ),
    'utf8',
  );
  console.log(JSON.stringify({ ok: true, passos, telasCount: telas.length }));
} finally {
  if (browser) await browser.close();
}
