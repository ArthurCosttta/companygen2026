const baseUrl = process.argv[2] || process.env.CG_APP_URL;
if (!baseUrl) {
  console.error('Uso: node scripts/check-live-onboarding.mjs https://app.example');
  process.exit(2);
}

const origin = new URL(baseUrl).origin;
async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw new Error(`${response.status} em ${url}`);
  return response.text();
}

try {
  const html = await read(`${origin}/?onboarding-check=${Date.now()}`);
  const mainAsset = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
  if (!mainAsset) throw new Error('Bundle principal não encontrado no HTML servido');
  const main = await read(`${origin}${mainAsset}`);
  const onboardingAsset = main.match(/OnboardingIgnitionView-[\w-]+\.js/)?.[0];
  if (!onboardingAsset) throw new Error('Componente OnboardingIgnitionView não encontrado no bundle');
  const onboarding = await read(`${origin}/assets/${onboardingAsset}`);
  if (!onboarding.includes('Confirmar catálogo e gerar 5 perguntas')) {
    throw new Error(`Build legado servido: ${onboardingAsset} não contém a entrada direta das cinco perguntas`);
  }
  if (onboarding.includes('O cliente compra mais no balcão ou pelo WhatsApp?')) {
    throw new Error(`Build legado servido: ${onboardingAsset} ainda contém Itens & Canal`);
  }
  console.log(`Onboarding novo publicado em ${origin}: ${mainAsset} -> ${onboardingAsset}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
