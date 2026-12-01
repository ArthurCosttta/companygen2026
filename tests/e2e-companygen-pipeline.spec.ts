import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const user = { id: '77777777-7777-4777-8777-777777777770', aud: 'authenticated', role: 'authenticated', email: 'pipeline@companygen.test' };
const questions = ['media_upload', 'service_price_matrix', 'single_choice_cards', 'team_roster', 'multi_chips'].map((type, index) => ({
  id: `q_${index + 1}`, order: index + 1, type,
  title: [
    'Quais fotos reais mostram a limpeza de pele e quem faz a avaliação facial?',
    'Limpeza de pele a R$ 180 e avaliação facial a R$ 90: os tempos de 60 e 30 min estão certos?',
    'O que mais impede agendar a limpeza de pele na Clínica Aurora?',
    'Quem realiza a avaliação facial e em quanto tempo responde pelo WhatsApp?',
    'Pix e cartão são aceitos? Qual orientação a cliente recebe antes da limpeza de pele?',
  ][index],
  helperText: 'Confirme os dados de limpeza de pele e avaliação facial da Clínica Aurora.', mapsToTarget: `onboarding.answers.q_${index + 1}`,
  ...(type === 'single_choice_cards' ? { options: [{ id: 'tempo', label: 'Falta de tempo' }, { id: 'preco', label: 'Preço da sessão' }] } : {}),
  ...(type === 'multi_chips' ? { options: [{ id: 'pix', label: 'Pix' }, { id: 'cartao', label: 'Cartão' }] } : {}),
}));

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`onboarding pipeline ${viewport.width}px`, async ({ page }) => {
    const screenshotDir = process.env.CG_SCREENSHOT_DIR;
    const capture = async (name: string) => {
      if (!screenshotDir) return;
      await mkdir(screenshotDir, { recursive: true });
      if (name === 'onboarding-telas-selecionadas') {
        await expect(page.getByTestId('prebuild-total-credits')).toContainText('13 cr');
        await page.waitForTimeout(3500);
      }
      await page.screenshot({ path: path.join(screenshotDir, `${name}-${viewport.width}.png`), animations: 'disabled' });
      if (name === 'onboarding-telas-selecionadas' && viewport.width === 390) {
        await page.screenshot({ path: path.join(screenshotDir, 'onboarding-telas-selecionadas-completo-390.png'), fullPage: true, animations: 'disabled' });
      }
    };
    await page.setViewportSize(viewport);
    await page.addInitScript((authUser) => {
      try {
        localStorage.setItem('sb-irahjajgudbdkgggffum-auth-token', JSON.stringify({ access_token: 'tok-pipeline', refresh_token: 'ref-pipeline', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: authUser }));
        localStorage.setItem('cg_theme', 'light');
      } catch {
        // O HTML gerado roda em iframe isolado, sem acesso ao storage do app.
      }
    }, user);
    await page.route('https://irahjajgudbdkgggffum.supabase.co/auth/v1/**', (route) => route.fulfill({ json: user }));
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    let buildBody: any = null;
    const fixtureHtml = process.env.CG_E2E_VITRINE_HTML
      ? await readFile(process.env.CG_E2E_VITRINE_HTML, 'utf8')
      : '<html><body>Vitrine clínica</body></html>';
    let revision = 1;
    let profile: any = { schemaVersion: 1, onboarding: { fichaCompleted: false, storeGenerated: false }, business: { name: '', segment: '', businessModel: 'servicos' }, brand: {}, whatsapp: {}, payment: {}, catalog: { products: [] }, publishedStore: { published: false } };
    await page.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/profile') {
        if (route.request().method() === 'PUT') { const body = route.request().postDataJSON(); profile = body.profile || body.data || profile; revision++; }
        return route.fulfill({ json: { ok: true, revision, profile } });
      }
      if (pathname === '/api/store-molde/analyze-brief') return route.fulfill({ json: { ok: true, questionsJson: { schemaVersion: '2.0', detectedNiche: 'Clínica de Estética', recommendedCampaignTheme: 'consultorio', contextSummaryPt: 'Clínica de estética com limpeza de pele e avaliação facial.', businessCardPreview: { titulo: 'Ficha', pilares: ['Serviços reais'] }, questions }, understandingSummary: { recommendedExtraPages: [] } } });
      if (pathname === '/api/pipeline/onboarding-autofill') return route.fulfill({ json: { ok: true, selectedOptionId: null, selectedLabel: '', customNote: 'Fotos do ambiente ainda não anexadas; responsável pelo atendimento não informado.', source: 'fixture_autoral' } });
      if (pathname === '/api/pipeline/understand-business') {
        const input = route.request().postDataJSON().input;
        return route.fulfill({ json: { ok: true, status: 'ready', storeBrief: {
          schemaVersion: 'cg-storebrief/3.0', nichoArquitetura: 'editorial_servicos', businessModel: 'servicos',
          mecanicaConversao: { tipo: 'agendamento_whatsapp', ctaPrincipal: 'Agendar pelo WhatsApp' },
          empresa: { nome: input.primeiraTela.nome, segmento: input.primeiraTela.segmento, whatsapp: input.primeiraTela.whatsapp, sobreALoja: input.primeiraTela.descricao },
          catalogo: input.catalogoConfirmado,
          onboarding: { respostasEspecificas: Object.fromEntries(input.perguntasERespostas.map((q: any) => [q.id, q.answer])) },
          paginasSolicitadas: input.telasEscolhidas,
        } } });
      }
      if (pathname === '/api/pipeline/build-package') { buildBody = route.request().postDataJSON(); return route.fulfill({ json: { ok: true, rendererMode: 'editorial_html_v18', promptId: 'estacao2_editorial_html_v18', promptHashes: { storefront: 'editorial-test-hash', whatsapp: 'whatsapp-test-hash' }, vitrineHtml: fixtureHtml, extraPages: { 'campanha-natal.html': '<html><body>Vale-Presente</body></html>' }, whatsappPack: { schema: 'companygen-whatsapp-pack/v2', padroes: [], especificasDaPagina: [], objecoes: [] } } }); }
      if (pathname === '/api/workspace/cg1/state') return route.fulfill({ json: { ok: true, stateDoc: buildBody ? { schemaVersion: 'cg/1.0', storeId: 'Clínica Aurora', rendererMode: 'editorial_html_v18', promptId: 'estacao2_editorial_html_v18', promptHashes: { storefront: 'editorial-test-hash', whatsapp: 'whatsapp-test-hash' }, htmlPublic: fixtureHtml, htmlEditor: fixtureHtml, extraPages: { 'campanha-natal.html': '<html><body>Vale-Presente</body></html>' }, whatsappPack: { schema: 'companygen-whatsapp-pack/v2' } } : null } });
      return route.fulfill({ json: { ok: true, balance: 100, revision, profile } });
    });
    await page.goto('/');
    await expect(page.getByTestId('ignition-store-input')).toBeVisible();
    await page.getByTestId('ignition-store-input').fill('Clínica Aurora');
    await page.getByTestId('ignition-description-input').fill('Limpeza de pele | R$ 180,00 | 60 min\nAvaliação facial | R$ 90,00 | 30 min');
    await page.getByRole('textbox', { name: 'Nome do novo item' }).fill('Limpeza de pele');
    await page.getByRole('textbox', { name: 'Preço do novo item em reais' }).fill('180,00');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByRole('textbox', { name: 'Nome do novo item' }).fill('Avaliação facial');
    await page.getByRole('textbox', { name: 'Preço do novo item em reais' }).fill('90,00');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByTestId('onboarding-step1-next').click();
    await expect(page.getByTestId('ignition-ai-autofill-toggle-0')).toBeVisible();
    await page.getByTestId('ignition-ai-autofill-toggle-0').click();
    await page.getByTestId('ignition-ai-autofill-input-0').fill('Temos fotos do ambiente, ainda não anexadas');
    await page.locator('input[accept=".txt,.md,.csv,.json,text/plain,text/csv,application/json"]').setInputFiles({ name: 'provas.txt', mimeType: 'text/plain', buffer: Buffer.from('Equipe atende em São Paulo; responsável ainda não informado') });
    await expect(page.getByTestId('ignition-ai-autofill-input-0')).toHaveValue(/responsável ainda não informado/);
    await capture('onboarding-ia-anexo');
    await page.getByTestId('ignition-ai-autofill-submit-0').click();
    await page.getByTestId('ignition-glm-next-btn').click();
    await expect(page.getByPlaceholder('Ex.: Consulta inicial | R$ 150,00 | 60 min')).toHaveValue(/Limpeza de pele/);
    await capture('onboarding-precos-reais');
    for (let index = 1; index < 4; index++) await page.getByTestId('ignition-glm-next-btn').click();
    await expect(page.getByText('Pix', { exact: true })).toBeVisible();
    await page.getByTestId('ignition-glm-finish-btn').click();
    await page.getByTestId('ignition-whatsapp-input').fill('(11) 98765-4321');
    await expect(page.getByText('Estética & Beleza', { exact: false })).toBeVisible();
    await page.getByTestId('prebuild-cart-page-campanha_natal_presente').click();
    await capture('onboarding-telas-selecionadas');
    await page.getByTestId('prebuild-confirm-build-btn').click();
    await expect.poll(() => buildBody).not.toBeNull();
    expect(buildBody.extraIds).toEqual(['campanha_natal_presente']);
    expect(buildBody.rendererMode).toBe('editorial_html_v18');
    expect(buildBody.storeBrief.schemaVersion).toBe('cg-storebrief/3.0');
    expect(buildBody.storeBrief.nichoArquitetura).toBe('editorial_servicos');
    expect(buildBody.storeBrief.mecanicaConversao.tipo).toBe('agendamento_whatsapp');
    expect(buildBody.storeBrief.catalogo.map((item: any) => item.nome)).toEqual(['Limpeza de pele', 'Avaliação facial']);
    expect(buildBody.storeBrief.onboarding.respostasEspecificas.q_1).toContain('responsável pelo atendimento não informado');
    await expect(page.getByTestId('cg1-compiled-iframe')).toBeVisible();
    await expect(page.frameLocator('[data-testid="cg1-compiled-iframe"]').locator('body')).toContainText(
      process.env.CG_E2E_VITRINE_HTML ? 'Atelier Veste Urbana' : 'Vitrine clínica',
    );
    await page.waitForTimeout(900);
    await capture('app-editor-v18');
    if (screenshotDir && process.env.CG_E2E_VITRINE_HTML) {
      await page.frameLocator('[data-testid="cg1-compiled-iframe"]').locator('body').screenshot({
        path: path.join(screenshotDir, `app-vitrine-iframe-${viewport.width}.png`),
        animations: 'disabled',
      });
    }
    await expect(page.getByRole('button', { name: 'campanha natal' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pack WhatsApp' })).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('cg1-editor-zip-btn').click();
    const download = await downloadPromise;
    const zip = await JSZip.loadAsync(await readFile(await download.path()));
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['index.html', 'vitrine.html', 'campanha-natal.html', 'whatsapp-pack.json']));
    expect(errors).toEqual([]);
    if (viewport.width === 390) expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
}
