import { readEditorialCatalogData } from './editorial-catalog-data.mjs';

const count = (value, pattern) => [...String(value || '').matchAll(pattern)].length;

export function repairEditorialHeroReadability(html) {
  const source = String(html || '');
  if (!/\.hero-stack\s*>\s*\*\s*\{\s*grid-area\s*:\s*1\s*\/\s*1\s*;?\s*\}/i.test(source) || !/class=["']hero-title["']/.test(source) || !/class=["']hero-photo["']/.test(source)) {
    return { html: source, repairs: [] };
  }
  const css = `
  /* CompanyGen: mantém o título e as ações legíveis quando o modelo empilha todos os filhos do hero. */
  .hero-stack{grid-template-columns:minmax(0,1fr);gap:14px;max-width:min(100%,1180px);padding:95px 20px 50px}
  .hero-stack>*{grid-area:auto}
  .hero-title{max-width:14ch;margin:0 auto;text-wrap:balance;font-size:clamp(3.8rem,7vw,7rem)}
  .hero-stroke{display:none}
  .hero-photo{margin:0 auto;width:200px;height:260px}
  .hero-meta,.hero-sub,.hero-cta{margin-top:0}
  .hero-cta{margin-left:auto;margin-right:auto}
  @media(max-width:600px){.hero-stack{padding:110px 20px 70px;gap:15px}.hero-title{font-size:clamp(3.2rem,12vw,5rem)}.hero-photo{width:180px;height:240px}.hero-sub{font-size:.9rem}}
`;
  return { html: source.replace(/<\/style>/i, `${css}</style>`), repairs: ['hero_stack_all_children_overlap'] };
}

export function embedEditorialBrandLogo(html, logoUrl, companyName = '') {
  const source = String(html || '');
  const url = String(logoUrl || '');
  if (!url || source.includes(url)) return { html: source, repairs: [] };
  const attr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  let inserted = false;
  const next = source.replace(/<header\b[^>]*>[\s\S]*?<\/header>/i, (header) => header.replace(/(<span\b[^>]*class=["'][^"']*\bbrand\b[^"']*["'][^>]*>)([\s\S]*?)(<\/span>)/i, (_match, open, _oldContent, close) => {
    inserted = true;
    return `${open}<img class="cg-brand-logo" src="${attr(url)}" alt="Logo ${attr(companyName)}">${close}`;
  }));
  if (!inserted) return { html: source, repairs: [] };
  return { html: next.replace(/<\/style>/i, '.cg-brand-logo{display:block;width:150px;max-width:42vw;height:38px;object-fit:contain}</style>'), repairs: ['brand_logo_embedded'] };
}

export function repairEditorialCatalogInterpolation(html) {
  const source = String(html || '');
  if (!source.includes('offersEl.innerHTML = list.map') || !source.includes('catsEl.innerHTML = html')) return { html: source, repairs: [] };
  const replacements = [
    ["'+initials(p.nome)+'", "'+esc(initials(p.nome))+'"],
    ["'+p.nome+'", "'+esc(p.nome)+'"],
    ["'+p.categoria+'", "'+esc(p.categoria)+'"],
    ["'+p.sku+'", "'+esc(p.sku)+'"],
    ["'+p.unidadeVenda+'", "'+esc(p.unidadeVenda)+'"],
    ["'+p.descricao+'", "'+esc(p.descricao)+'"],
    ["'+p.variacoes.join(\", \")+'", "'+esc(p.variacoes.join(\", \"))+'"],
    ["'+c+'", "'+esc(c)+'"],
  ];
  let next = source;
  for (const [from, to] of replacements) next = next.replaceAll(from, to);
  if (next === source) return { html: source, repairs: [] };
  const escapeFn = `function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\\\"":"&quot;","'":"&#39;"}[c];});}\n`;
  if (!/function\s+esc\s*\(/.test(next)) next = next.replace(/("use strict";)/, `$1\n${escapeFn}`);
  return { html: next, repairs: ['catalog_html_escaping'] };
}

export function syncEditorialCatalogSummary(html, catalogo) {
  const source = String(html || '');
  if (!Array.isArray(catalogo) || catalogo.length < 25 || !source.includes('id="cg-catalog-data"') || source.includes('data-cg-count-sync')) return { html: source, repairs: [] };
  const initialTotal = catalogo.length;
  const initialCategories = new Set(catalogo.map((item) => item.categoria)).size;
  const script = `<script data-cg-count-sync>(function(){
    var catalogo=JSON.parse(document.getElementById("cg-catalog-data").textContent);
    var total=catalogo.length, categorias=new Set(catalogo.map(function(item){return item.categoria;})).size;
    var oldTotal=${initialTotal}, oldCategories=${initialCategories};
    document.querySelectorAll(".hero-meta b").forEach(function(el){var value=el.textContent.trim();if(value===String(oldTotal))el.textContent=String(total);else if(value===String(oldCategories))el.textContent=String(categorias);});
    var walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),node;
    while((node=walker.nextNode())){var value=node.nodeValue;if(value.indexOf(oldTotal+" itens")>-1||value.indexOf(oldCategories+" categorias")>-1){node.nodeValue=value.split(oldTotal+" itens").join(total+" itens").split(oldCategories+" categorias").join(categorias+" categorias");}}
  })();</script>`;
  return { html: source.replace(/<\/body>/i, `${script}</body>`), repairs: ['catalog_summary_sync'] };
}

export function inspectEditorialHtmlQuality(html, { requireCatalogPatchContract = false } = {}) {
  const source = String(html || '');
  const styles = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join('\n');
  const issues = [];
  if (source.length < 10_000) issues.push('HTML editorial curto demais para as seções e interações exigidas.');
  if (styles.length < 4_000) issues.push('CSS editorial incompleto.');
  if (!/fonts\.googleapis\.com/i.test(source) || !/Plus Jakarta Sans/i.test(source) || !/JetBrains Mono/i.test(source) || !/(?:Instrument Serif|Cormorant Garamond)/i.test(source)) {
    issues.push('Fontes da Seção 2B ausentes.');
  }
  if (count(source, /<section\b/gi) < 3 || count(source, /<h2\b/gi) < 2) issues.push('A página precisa de seções editoriais distintas.');
  if (!/@media\s*\([^)]*max-width/i.test(styles)) issues.push('Falta adaptação CSS para mobile.');
  if (!/addEventListener\s*\(/.test(source)) issues.push('Falta interação JavaScript com addEventListener.');
  if (/\bonclick\s*=|\bonchange\s*=/i.test(source)) issues.push('Eventos inline não são aceitos.');
  if (!/(?:wa\.me\/|api\.whatsapp\.com\/send)/i.test(source)) issues.push('Falta ação de WhatsApp na página.');
  if (/espaço reservado|placeholder (?:de |para )?(?:foto|imagem)|lorem ipsum|nome da (?:sua )?(?:loja|empresa)|um começo concreto para/i.test(source)) {
    issues.push('Há texto genérico ou espaço reservado no HTML.');
  }
  const visibleMarkup = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  if (/\$\{[^}]{1,200}\}|'\s*\+\s*esc\s*\(/.test(visibleMarkup)) issues.push('O HTML contém interpolação não resolvida no conteúdo visível.');
  if (requireCatalogPatchContract && (!readEditorialCatalogData(source) || !/data-cg-catalog-root\b/i.test(source) || !/getElementById\s*\(\s*["']cg-catalog-data["']\s*\)|querySelector\s*\(\s*["']#cg-catalog-data["']\s*\)/.test(source))) {
    issues.push('Falta o contrato de catálogo atualizável sem recriar o HTML.');
  }
  return { ok: issues.length === 0, issues, htmlLength: source.length, cssLength: styles.length };
}
