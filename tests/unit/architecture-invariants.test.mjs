import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { compileGlmV4DesignSystem } from '../../server/storefront/cg-v4-engine.mjs';
import { parseUniversalSpreadsheet } from '../../shared/xlsx/core.mjs';

const ROOT = process.cwd();

test('Invariant: CG1 GLM V4 engine is wired as primary storefront, editor & compiler (no legacy fallback trap)', async () => {
  const [customerSrc, publicRouteSrc, loaderSrc, workspaceSrc, synthSrc, appSrc] = await Promise.all([
    readFile(path.join(ROOT, 'src/components/views/storefront/CustomerStorefrontView.tsx'), 'utf8'),
    readFile(path.join(ROOT, 'src/app/PublicStorefrontRoute.tsx'), 'utf8'),
    readFile(path.join(ROOT, 'server/public-storefront-loader.mjs'), 'utf8'),
    readFile(path.join(ROOT, 'server/workspace.mjs'), 'utf8'),
    readFile(path.join(ROOT, 'src/components/views/onboarding/OnboardingSynthesisStage.tsx'), 'utf8'),
    readFile(path.join(ROOT, 'src/app/App.tsx'), 'utf8'),
  ]);

  assert.match(customerSrc, /useCgStorefrontCompiler/, 'CustomerStorefrontView must bind useCgStorefrontCompiler');
  assert.match(customerSrc, /data-testid="cg1-compiled-iframe"/, 'CustomerStorefrontView must render cg1-compiled-iframe');
  assert.match(publicRouteSrc, /cg1PublicHtml/, 'PublicStorefrontRoute must support cg1PublicHtml');
  assert.match(publicRouteSrc, /data-testid="public-cg1-iframe"/, 'PublicStorefrontRoute must render public-cg1-iframe');
  assert.match(loaderSrc, /storefront-cg1\.json/, 'public-storefront-loader must read storefront-cg1.json');
  assert.match(workspaceSrc, /handleCg1CompilerRoutes/, 'workspace.mjs must mount handleCg1CompilerRoutes');
  assert.match(workspaceSrc, /compileCg1Storefront/, 'workspace.mjs must refresh compileCg1Storefront on profile/catalog saves');
  assert.match(synthSrc, /\/api\/workspace\/cg1\/compile/, 'OnboardingSynthesisStage must compile CG1 storefront');

  // Personalizar Vitrine must NEVER load legacy ArchetypeComposerView or resurrect Sidebar/Topbar
  assert.match(appSrc, /Cg1StorefrontEditorView/, 'App.tsx must route Personalizar Vitrine to Cg1StorefrontEditorView');
  assert.doesNotMatch(appSrc, /ArchetypeComposerView/, 'App.tsx must not render legacy ArchetypeComposerView');
  assert.match(appSrc, /archetypeComposerOpen/, 'App.tsx should include archetypeComposerOpen inside hideLegacyChrome');
});

test('Invariant: Server stays lean (no eager Python ML prewarm) and raster images render with no-referrer & spreadsheet imageUrl', async () => {
  const [workspaceSrc, xlsxSrc] = await Promise.all([
    readFile(path.join(ROOT, 'server/workspace.mjs'), 'utf8'),
    readFile(path.join(ROOT, 'src/components/views/storefront/UniversalCatalogXlsxModal.tsx'), 'utf8'),
  ]);

  assert.doesNotMatch(workspaceSrc, /prewarmLocalSttAndVision\s*\(/, 'Boot must NOT eagerly warm up heavy Python STT/BLIP models');
  assert.match(xlsxSrc, /imageCol\s*=\s*findCol/, 'UniversalCatalogXlsxModal must extract imageUrl column');
  assert.doesNotMatch(xlsxSrc, /imageUrl:\s*['"]['"]/, 'UniversalCatalogXlsxModal must preserve item.imageUrl instead of discarding it');

  const out = compileGlmV4DesignSystem({
    storeId: 'inv-store',
    storeName: 'Loja Invariante',
    catalogProducts: [
      {
        sku: 'SKU-1',
        name: 'Produto Teste',
        categoryId: 'Geral',
        priceCents: 4990,
        imageUrl: 'https://cdn.example.com/foto.jpg',
      },
    ],
    mode: 'public',
  });
  assert.match(out.html, /referrerpolicy="no-referrer"/i);
  assert.match(out.html, /https:\/\/cdn\.example\.com\/foto\.jpg/);
});

test('Invariant: ZIP builder uses CG1 public HTML, inlines CSS fallback, and ABRIR-VITRINE.bat + abrir-vitrine.ps1 serve HTML+CSS+JS concurrently with HTTP 200', async () => {
  const zipSrc = await readFile(path.join(ROOT, 'src/components/views/storefront/storefront-zip-builder.ts'), 'utf8');
  assert.match(zipSrc, /\/api\/workspace\/cg1\/public-html/);
  assert.match(zipSrc, /<style id="cg-inline-styles">/);
  assert.match(zipSrc, /zip\.file\('abrir-vitrine\.ps1'/);
  assert.match(zipSrc, /zip\.file\('ABRIR-VITRINE\.bat'/);

  if (process.platform !== 'win32') return;

  const psM = zipSrc.match(/const psScript = \[([\s\S]*?)\]\.join\([^)]*\);/);
  const batM = zipSrc.match(/const abrirBat = \[([\s\S]*?)\]\.join\(/);
  assert.ok(psM && batM, 'Could not extract abrir-vitrine.ps1 or ABRIR-VITRINE.bat templates');

  const psScript = eval(`[${psM[1]}]`).join('\r\n');
  const abrirBat = eval(`[${batM[1]}]`).join('\r\n');

  const tmp = await mkdtemp(path.join(os.tmpdir(), 'cg-zip-bat-'));
  let child = null;
  try {
    await Promise.all([
      writeFile(path.join(tmp, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>Vitrine</h1><script src="app.js"></script></body></html>'),
      writeFile(path.join(tmp, 'styles.css'), 'body{background:#fff;color:#09090b;}'),
      writeFile(path.join(tmp, 'app.js'), 'window.__cgLoaded=true;'),
      writeFile(path.join(tmp, 'abrir-vitrine.ps1'), psScript),
      writeFile(path.join(tmp, 'ABRIR-VITRINE.bat'), abrirBat),
    ]);

    child = spawn('cmd.exe', ['/c', 'ABRIR-VITRINE.bat'], {
      cwd: tmp,
      env: { ...process.env, CG_BAT_NO_BROWSER: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let logs = '';
    child.stdout.on('data', (d) => { logs += d.toString(); });
    child.stderr.on('data', (d) => { logs += d.toString(); });

    const deadline = Date.now() + 7000;
    let baseUrl = '';
    while (Date.now() < deadline && !baseUrl) {
      const m = logs.match(/http:\/\/127\.0\.0\.1:\d+\/index\.html/);
      if (m) {
        baseUrl = m[0].replace(/\/index\.html$/, '');
        break;
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.ok(baseUrl, `ABRIR-VITRINE.bat failed to start HTTP listener. Logs:\n${logs}`);

    const [rHtml, rCss, rJs] = await Promise.all([
      fetch(`${baseUrl}/index.html`),
      fetch(`${baseUrl}/styles.css`),
      fetch(`${baseUrl}/app.js`),
    ]);
    assert.equal(rHtml.status, 200);
    assert.match(rHtml.headers.get('content-type') || '', /text\/html/i);
    assert.equal(rCss.status, 200);
    assert.match(rCss.headers.get('content-type') || '', /text\/css/i);
    assert.match(await rCss.text(), /background:#fff/);
    assert.equal(rJs.status, 200);
    assert.match(rJs.headers.get('content-type') || '', /javascript/i);
  } finally {
    if (child?.pid) {
      try { spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)]); } catch {}
    }
    await rm(tmp, { recursive: true, force: true });
  }
});

test('Invariant: parseUniversalSpreadsheet skips executive summary blocks to detect real product catalog header', async () => {
  const sample = [
    ',,,,,,',
    ',FarmaciaSub — Catálogo Geral & Controle de Estoque,,,,,',
    ',"Base estruturada com 300 SKUs",,,,',
    ',Total de Produtos (SKUs),Unidades em Estoque,Valor Total em Custo,Potencial de Venda,Itens para Repor / Zerados,',
    ',Resumo por Categoria,,,,,',
    ',Categoria,Qtd. SKUs,Unidades em Estoque,Valor Custo Estoque (R$),Valor Venda Estoque (R$),Margem Média (%)',
    ',Medicamentos Isentos (MIP),,,,,',
    ',TOTAL GERAL,,,,,',
    'Código SKU,Código de Barras (EAN),Nome do Produto,Apresentação / Embalagem,Categoria,Marca / Laboratório,Exige Receita?,Preço Custo (R$),Preço Venda (R$),Margem (%),Estoque Atual,Estoque Mínimo,Status Estoque,Validade Próxima,Localização Gôndola',
    'FS-1001,7897865793031,Dipirona Monoidratada 500mg,10 Comprimidos,Medicamentos Isentos (MIP),Medley,Não,5.09,7.21,,1,8,,06/2027,Balcão MIP',
    'FS-1002,7897340365066,Dipirona Monoidratada 1g,10 Comprimidos,Medicamentos Isentos (MIP),EMS,Não,5.25,7.28,,8,8,,10/2027,Balcão MIP',
  ].join('\n');

  const parsed = await parseUniversalSpreadsheet(sample, 'farmacia.csv');
  assert.equal(parsed.sheets.length, 1);
  assert.ok(parsed.sheets[0].headers.includes('Nome do Produto'));
  assert.ok(parsed.sheets[0].headers.includes('Preço Venda (R$)'));
  assert.equal(parsed.sheets[0].rows.length, 2);
});

test('Invariant: AI timeouts cannot trap user (client fetch timeout > server AI timeout, analyze-brief disables thinking & has client fallback)', async () => {
  const [clientSrc, moldeSrc, ignitionSrc, compilerSrc] = await Promise.all([
    readFile(path.join(ROOT, 'src/services/supabase-client.ts'), 'utf8'),
    readFile(path.join(ROOT, 'server/storefront-molde-fs.mjs'), 'utf8'),
    readFile(path.join(ROOT, 'src/components/views/onboarding/OnboardingIgnitionView.tsx'), 'utf8'),
    readFile(path.join(ROOT, 'server/storefront/cg1-compiler-routes.mjs'), 'utf8'),
  ]);

  const aiClientM = clientSrc.match(/const AI_FETCH_TIMEOUT_MS\s*=\s*(\d+)/);
  const longClientM = clientSrc.match(/const LONG_FETCH_TIMEOUT_MS\s*=\s*(\d+)/);
  assert.ok(aiClientM && Number(aiClientM[1]) >= 100000, 'AI_FETCH_TIMEOUT_MS must comfortably exceed server AI JSON timeout');
  assert.ok(longClientM && Number(longClientM[1]) >= 180000, 'LONG_FETCH_TIMEOUT_MS must comfortably exceed CG1 compile timeout');
  assert.match(clientSrc, /LONG_FETCH_TIMEOUT_MS[\s\S]*\/api\/workspace\/cg1\/|\/api\/workspace\/cg1\/[\s\S]*LONG_FETCH_TIMEOUT_MS/);

  assert.match(moldeSrc, /perAttemptTimeout\s*=\s*Math\.max\(4000,\s*Math\.min\(60000/);
  assert.match(moldeSrc, /analyze-brief[\s\S]*?enableThinking:\s*false/);
  assert.match(ignitionSrc, /generateContextualBriefQuestions/, 'OnboardingIgnitionView must include local fallback if analyze-brief ever fails');
  assert.match(compilerSrc, /stream_options:\s*\{\s*include_usage:\s*true\s*\}/);
});


