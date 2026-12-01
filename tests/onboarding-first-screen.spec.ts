import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const user = { id: '79797979-7979-4797-8797-797979797979', aud: 'authenticated', role: 'authenticated', email: 'onboarding@companygen.test' };
const questions = Array.from({ length: 5 }, (_, index) => ({
  id: `q_${index + 1}`,
  order: index + 1,
  type: 'single_choice_cards',
  title: `Como apresentar a ração de 10 kg da Bicho & Brisa na etapa ${index + 1}?`,
  helperText: 'Confirme a informação do catálogo.',
  mapsToTarget: `onboarding.answers.q_${index + 1}`,
  options: [{ id: 'a', label: 'Com foto real' }, { id: 'b', label: 'Com descrição factual' }],
}));

test('primeira tela confirma catálogo e abre cinco perguntas sem perder resposta ao voltar', async ({ page }) => {
  await page.addInitScript((authUser) => {
    localStorage.setItem('sb-irahjajgudbdkgggffum-auth-token', JSON.stringify({
      access_token: 'tok-onboarding', refresh_token: 'ref-onboarding', token_type: 'bearer',
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: authUser,
    }));
  }, user);
  await page.route('https://irahjajgudbdkgggffum.supabase.co/auth/v1/**', (route) => route.fulfill({ json: user }));
  let questionCalls = 0;
  await page.route('**/api/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/api/profile') return route.fulfill({ json: { ok: true, revision: 1, profile: {
      schemaVersion: 1, onboarding: { fichaCompleted: false, storeGenerated: false },
      business: { name: '', segment: '', businessModel: 'produtos' }, brand: {}, whatsapp: {}, payment: {},
      catalog: { products: [] }, publishedStore: { published: false },
    } } });
    if (pathname === '/api/store-molde/analyze-brief') {
      questionCalls++;
      return route.fulfill({ json: { ok: true, questionsJson: {
        schemaVersion: '2.0', detectedNiche: 'Pet Shop', recommendedCampaignTheme: 'evergreen',
        contextSummaryPt: 'Bicho & Brisa, ração de 10 kg.', questions,
      } } });
    }
    return route.fulfill({ json: { ok: true, balance: 100 } });
  });

  await page.goto(process.env.CG_TEST_BASE_URL || '/');
  await expect(page.getByTestId('ignition-store-input')).toBeVisible();
  await page.getByTestId('ignition-store-input').fill('Bicho & Brisa');
  await page.getByTestId('ignition-description-input').fill('Pet shop com ração de 10 kg e banho.');
  await page.getByRole('textbox', { name: 'Nome do novo item' }).fill('Ração de 10 kg');
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nome do novo item' }).fill('Banho');
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(page.getByText('Ordene até 5 itens em destaque na capa')).toBeVisible();
  await page.getByRole('button', { name: 'Subir Banho' }).click();
  await expect(page.getByRole('textbox', { name: 'Nome do item 1' })).toHaveValue('Banho');
  await mkdir(path.join('test-results', 'onboarding'), { recursive: true });
  await page.screenshot({ path: path.join('test-results', 'onboarding', 'primeira-tela.png'), fullPage: true });

  await page.getByTestId('onboarding-step1-next').click();
  await expect(page.getByTestId('ignition-glm-questions-stage')).toBeVisible();
  await expect(page.getByText('Como apresentar a ração de 10 kg da Bicho & Brisa na etapa 1?')).toBeVisible();
  await page.getByRole('button', { name: 'Com descrição factual' }).click();
  await page.screenshot({ path: path.join('test-results', 'onboarding', 'pergunta-personalizada.png'), fullPage: true });

  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Nome do item 1' })).toHaveValue('Banho');
  await page.getByTestId('onboarding-step1-next').click();
  await expect(page.getByText('Como apresentar a ração de 10 kg da Bicho & Brisa na etapa 1?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Com descrição factual' })).toHaveClass(/border-\[#09090B\]/);
  expect(questionCalls).toBe(1);
});
