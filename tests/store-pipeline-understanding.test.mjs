import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { understandBusinessWithGlm, extractPageContext, generateWhatsappPackWithGlm } from '../server/lib/store-pipeline.mjs';

const item = { sku: 'A-1', nome: 'Vestido Aurora', categoria: 'Moda', descricao: 'Vestido midi', especificacoes: [], precoCentavos: 18900, unidadeVenda: 'unidade', estoque: 4, variacoes: ['M'], fotoRealUrl: null };
const brief = { schemaVersion: 'cg-storebrief/3.0', empresa: { nome: 'Ateliê Aurora', segmento: 'Moda', whatsapp: '5511999999999' }, catalogo: [item], onboarding: { respostasEspecificas: { q_1: 'lookbook', q_2: 'vestido', q_3: 'tamanho', q_4: 'atendimento', q_5: 'Pix' } }, paginasSolicitadas: [{ id: 'vitrine', titulo: 'Vitrine Principal', objetivo: 'Vender o vestido' }] };

describe('encadeamento entendimento → página → WhatsApp', () => {
  it('aceita StoreBrief com SKU confirmado e preserva as cinco respostas', async () => {
    const out = await understandBusinessWithGlm({ input: { primeiraTela: { whatsapp: '5511999999999' }, catalogoConfirmado: [item] }, completionFn: async () => ({ content: JSON.stringify({ status: 'ready', storeBrief: brief }), usage: { total_tokens: 1 } }) });
    assert.equal(out.storeBrief.catalogo[0].sku, 'A-1');
    assert.equal(Object.keys(out.storeBrief.onboarding.respostasEspecificas).length, 5);
  });
  it('rejeita item inventado pelo prompt', async () => {
    const invented = { ...brief, catalogo: [{ ...item, sku: 'FAKE-1' }] };
    await assert.rejects(() => understandBusinessWithGlm({ input: { primeiraTela: { whatsapp: '5511999999999' }, catalogoConfirmado: [item] }, completionFn: async () => ({ content: JSON.stringify({ status: 'ready', storeBrief: invented }) }) }), /fora do catálogo/);
  });
  it('extrai ações reais do HTML para o próximo prompt', () => {
    const page = extractPageContext({ html: '<!DOCTYPE html><h1>Ateliê Aurora</h1><h2>Vestido Aurora</h2><a href="https://wa.me/5511999999999?text=Vestido">Pedir Vestido Aurora</a>', storeBrief: brief, extraPages: { 'combo-vip-upsell.html': '<h1>Combo VIP</h1>' } });
    assert.equal(page.itens[0].apareceNoHtml, true);
    assert.equal(page.acoesVisiveis[0].label, 'Pedir Vestido Aurora');
    assert.equal(page.telasExtras[0].titulos[0], 'Combo VIP');
  });
  it('recusa SKU e link inventados no Pack WhatsApp', async () => {
    const make = (group) => Array.from({ length: 10 }, (_, index) => ({ id: `${group}_${index}`, gatilho: 'consulta', baloes: ['Olá, posso ajudar.'], midiaSku: 'A-1', link: 'vitrine.html', funcao: 'enviar_texto' }));
    const pack = { schema: 'companygen-whatsapp-pack/v2', empresa: brief.empresa.nome, padroes: make('p'), especificasDaPagina: make('e'), objecoes: make('o') };
    const paginaGerada = { rotas: ['vitrine.html'], acoesVisiveis: [] };
    await assert.rejects(() => generateWhatsappPackWithGlm({ storeBrief: brief, paginaGerada, completionFn: async () => ({ content: JSON.stringify({ ...pack, padroes: [{ ...pack.padroes[0], midiaSku: 'INVENTADO' }, ...pack.padroes.slice(1)] }) }) }), /inventou o SKU/);
    await assert.rejects(() => generateWhatsappPackWithGlm({ storeBrief: brief, paginaGerada, completionFn: async () => ({ content: JSON.stringify({ ...pack, padroes: [{ ...pack.padroes[0], link: 'outra-pagina.html' }, ...pack.padroes.slice(1)] }) }) }), /inventou o link/);
  });
});
