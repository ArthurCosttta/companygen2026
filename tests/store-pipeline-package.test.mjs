import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  autofillOnboardingStepWithGlm,
  generateEditorialExtraPages,
  buildCompletePackage,
} from '../server/lib/store-pipeline.mjs';

const sampleBrief = {
  businessModel: 'servicos',
  empresa: {
    nome: 'Lumina Estética Avançada',
    segmento: 'Estética e Bem-Estar',
    cidade: 'São Paulo - SP',
    whatsapp: '5511999998888',
    diferenciais: ['Protocolos personalizados', 'Atendimento no mesmo dia'],
  },
  pagamento: {
    descontoPixPercent: 10,
    parcelasSemJuros: 6,
  },
  entrega: {
    prazoLabel: 'Atendimento em até 2h',
  },
  onboarding: {
    respostas: [
      { id: 'q1', pergunta: 'Qual o foco?', resposta: 'Protocolos faciais e corporais' },
    ],
  },
  paginasSolicitadas: [
    { id: 'home', titulo: 'Início', objetivo: 'Apresentar protocolos e agendar no WhatsApp' },
  ],
  catalogo: [
    {
      sku: 'LUM-001',
      nome: 'Limpeza de Pele Premium',
      categoria: 'Facial',
      precoCentavos: 24000,
      descricao: 'Protocolo completo com extração suave e máscara calmante.',
    },
    {
      sku: 'LUM-002',
      nome: 'Bioestimulador Facial',
      categoria: 'Rejuvenescimento',
      precoCentavos: 185000,
      descricao: 'Estímulo de colágeno com acompanhamento clínico.',
    },
  ],
};

describe('store-pipeline autofill & complete package', () => {
  it('autofillOnboardingStepWithGlm faz match determinístico com skipGlm=true', async () => {
    const out = await autofillOnboardingStepWithGlm({
      rawText: 'Atendemos no mesmo dia e damos 10% de desconto no Pix',
      questionTitle: 'Como funciona sua entrega e pagamento?',
      options: [
        { id: 'opt1', label: 'Entrega padrão em 5 dias úteis' },
        { id: 'opt2', label: 'Atendimento no mesmo dia com desconto no Pix' },
      ],
      skipGlm: true,
    });
    assert.equal(out.selectedOptionId, 'opt2');
    assert.equal(out.selectedLabel, 'Atendimento no mesmo dia com desconto no Pix');
    assert.ok(out.customNote.includes('Pix'));
    assert.equal(out.source, 'deterministic_fallback');
  });

  it('telas extras usam o prompt editorial ativo e retornam 3 HTMLs distintos', async () => {
    const received = [];
    const { pages, traces } = await generateEditorialExtraPages({
      storeBrief: sampleBrief,
      extraIds: ['campanha_natal_presente', 'combo_vip_upsell', 'oferta_entrada_downsell'],
      vitrineHtml: '<!doctype html><html><head><style>body{color:#123}</style></head><body>Vitrine</body></html>',
      completionFn: async (request) => {
        received.push(request);
        const { paginaSolicitada } = JSON.parse(request.userContent);
        return { content: `<!doctype html><html><head><title>${paginaSolicitada.titulo}</title><style>body{color:#123}</style></head><body><h1>Lumina Estética Avançada</h1><p>${paginaSolicitada.id}</p><a href="https://wa.me/5511999998888">Conversar</a><script>window.ready=true</script></body></html>`, model: 'modelo-teste', provider: 'fixture' };
      },
    });
    const filenames = Object.keys(pages);
    assert.deepEqual(filenames, [
      'campanha-natal.html',
      'combo-vip-upsell.html',
      'oferta-entrada-downsell.html',
    ]);
    for (const filename of filenames) {
      const html = pages[filename];
      assert.ok(html.includes('<style>'), `${filename} precisa de <style>`);
      assert.ok(!html.includes('onclick='), `${filename} não deve usar onclick inline`);
      assert.ok(html.includes('Lumina Estética Avançada'));
      assert.equal(traces[filename].promptId, 'estacao2_editorial_html_v18');
    }
    assert.equal(received.length, 3);
    assert.ok(received.every((request) => request.stage === 'extra_page' && request.systemPrompt.includes('TRAVAS VISUAIS INEGOCIÁVEIS DA SEÇÃO 2B')));
    assert.notEqual(pages['campanha-natal.html'], pages['combo-vip-upsell.html']);
    assert.notEqual(pages['combo-vip-upsell.html'], pages['oferta-entrada-downsell.html']);
  });

  it('prompt de cada tela extra recebe o catálogo e o objetivo daquela tela', async () => {
    const inputs = [];
    await generateEditorialExtraPages({
      storeBrief: {
        businessModel: 'produtos', nichoArquitetura: 'moda_lookbook', mecanicaConversao: { tipo: 'malinha_em_casa' },
        empresa: { nome: 'Atelier Veste Urbana', segmento: 'Moda Feminina', whatsapp: '5562999990000' },
        catalogo: [
          { sku: 'A-1', nome: 'Conjunto Linho', precoCentavos: 29900 },
          { sku: 'A-2', nome: 'Camisa Linho', precoCentavos: 18900 },
        ],
      },
      extraIds: ['combo_vip_upsell'],
      vitrineHtml: '<style>body{color:#123}</style>',
      completionFn: async (request) => {
        inputs.push(JSON.parse(request.userContent));
        return { content: '<!doctype html><html><head><style>body{color:#123}</style></head><body><h1>Atelier Veste Urbana</h1><a href="https://wa.me/5562999990000">Conversar</a><script>window.ready=true</script></body></html>', model: 'teste', provider: 'fixture' };
      },
    });
    assert.equal(inputs[0].paginaSolicitada.id, 'combo_vip_upsell');
    assert.equal(inputs[0].storeBrief.catalogo[1].nome, 'Camisa Linho');
    assert.match(inputs[0].vitrineReferencia, /color:#123/);
  });

  it('nova página adicionada usa o mesmo prompt editorial e recebe respostas do lojista', async () => {
    let received;
    const { pages, traces } = await generateEditorialExtraPages({
      storeBrief: sampleBrief,
      extraIds: ['tratamentos-faciais'],
      pageRequests: { 'tratamentos-faciais': { title: 'Tratamentos Faciais', objective: 'Explicar os protocolos reais', answers: { q_1: 'Explicar valores' } } },
      vitrineHtml: '<html><style>body{color:#123}</style></html>',
      completionFn: async (request) => {
        received = request;
        return { content: '<!doctype html><html><head><style>body{color:#123}</style></head><body><h1>Lumina Estética Avançada</h1><a href="https://wa.me/5511999998888">Agendar</a><script>window.ready=true</script></body></html>', model: 'teste', provider: 'fixture' };
      },
    });
    assert.ok(pages['tratamentos-faciais.html']);
    assert.equal(traces['tratamentos-faciais.html'].promptId, 'estacao2_editorial_html_v18');
    assert.equal(received.stage, 'extra_page');
    assert.equal(JSON.parse(received.userContent).paginaSolicitada.respostasDoLojista.q_1, 'Explicar valores');
  });

  it('buildCompletePackage recusa gerar página pelo antigo atalho sem prompt', async () => {
    await assert.rejects(
      buildCompletePackage({ storeBrief: sampleBrief, skipGlm: true }),
      /Geração sem prompt editorial foi removida/,
    );
  });
});
