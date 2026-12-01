import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildXlsxUint8Array } from '../shared/xlsx/core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const definitions = [
  { id:'verde-de-janela', name:'Verde de Janela', niche:'Jardinagem urbana', count:200, color:'#315845', accent:'#D5BE8B', mark:'VJ', variant:['vaso 12 cm','vaso 16 cm','vaso 20 cm','vaso 24 cm'], groups:[
    ['Plantas de interior','Jiboia verde|Costela-de-adão|Zamioculca|Lírio-da-paz|Ficus lyrata'],
    ['Folhagens','Calatéia orbifolia|Maranta tricolor|Peperômia obtusifolia|Antúrio vermelho|Alocásia polly'],
    ['Suculentas','Echeveria elegans|Haworthia zebra|Sedum burrito|Crassula ovata|Kalanchoe tomentosa'],
    ['Ervas','Manjericão genovês|Alecrim fresco|Hortelã pimenta|Tomilho limão|Sálvia comum'],
    ['Vasos','Vaso terracota Siena|Vaso cerâmica Nuvem|Cachepô concreto Areia|Vaso fibra Oliva|Cachepô barro Atlas'],
    ['Substratos','Substrato para folhagens|Substrato para suculentas|Mistura para hortaliças|Fibra de coco prensada|Composto orgânico fino'],
    ['Ferramentas','Pá de jardinagem curta|Tesoura de poda fina|Regador de bico longo|Pulverizador manual|Rastelo de mão'],
    ['Sementes','Semente de rúcula|Semente de coentro|Semente de girassol|Semente de tomate cereja|Semente de capuchinha'],
    ['Suportes','Suporte de parede ferro|Prateleira de madeira|Tutor de bambu|Suporte pendente corda|Gancho de teto'],
    ['Cuidados','Adubo NPK folhagens|Húmus de minhoca|Óleo de neem|Casca de pinus|Argila expandida'],
  ], test:'200 SKUs; busca, filtro, foto exata, variações e alteração de estoque.' },
  { id:'roda-norte', name:'Roda Norte', niche:'Bicicletas, peças e oficina', count:48, color:'#132D39', accent:'#F4A44C', mark:'RN', variant:['aro 26','aro 27,5','aro 29','universal'], groups:[['Peças','Câmara de ar reforçada|Pneu uso misto|Pastilha de freio|Corrente 9 velocidades|Câmbio traseiro|Cassete 11-36'],['Acessórios','Farol recarregável|Luz traseira USB|Suporte de garrafa|Bolsa de quadro|Bomba portátil|Cadeado em U']], test:'Compatibilidade, orçamento de reparo, prazo e agendamento.' },
  { id:'argila-viva', name:'Argila Viva', niche:'Cerâmica artesanal', count:36, color:'#754C3C', accent:'#E9D4BB', mark:'AV', variant:['areia','musgo','azul-petróleo'], groups:[['Mesa posta','Prato raso Aurora|Prato fundo Terra|Bowl orgânico|Caneca asa curva|Xícara espresso|Travessa oval'],['Decoração','Vaso cilíndrico|Vaso baixo|Porta-incenso arco|Cachepô com textura|Castiçal duplo|Saboneteira pedra']], test:'Peça única, dimensões, esmalte, estoque unitário e kits.' },
  { id:'modulo-solar-pro', name:'Módulo Solar Pro', niche:'Suprimentos solares B2B', count:52, color:'#17263D', accent:'#E6AD42', mark:'MS', variant:['pacote 10','pacote 25','pacote 50','caixa técnica'], groups:[['Fixação','Trilho alumínio 2 m|Grampo intermediário|Grampo final|Parafuso inox M8|Gancho de telha|Emenda de trilho|Suporte solo'],['Elétrica','Conector MC4|Cabo solar 4 mm|Cabo solar 6 mm|Disjuntor CC|String box 2 entradas|Terminal olhal']], test:'Pedido mínimo, preço por volume, especificação e prazo por região.' },
  { id:'bruma-termica', name:'Bruma Térmica', niche:'Climatização residencial', count:24, color:'#194D67', accent:'#C7E5EA', mark:'BT', variant:['residencial','comercial'], groups:[['Instalação','Instalação split 9 mil BTU|Instalação split 12 mil BTU|Instalação split 18 mil BTU|Instalação split 24 mil BTU'],['Manutenção','Limpeza de evaporadora|Higienização completa|Diagnóstico elétrico|Troca de capacitor'],['Visita técnica','Avaliação de vazamento|Revisão preventiva|Medida de carga térmica|Remoção de aparelho']], test:'Serviço versus produto, visita, área atendida, duração e agenda.' },
  { id:'pequena-orbita', name:'Pequena Órbita', niche:'Brinquedos educativos', count:42, color:'#563C8A', accent:'#FFD486', mark:'PO', variant:['3+ anos','5+ anos','7+ anos'], groups:[['Construção','Blocos magnéticos|Engrenagens coloridas|Ponte de madeira|Torre de equilíbrio|Circuito de bolinhas|Cidade modular|Pista de encaixe'],['Aprendizado','Jogo de frações|Cartas de animais|Ábaco de madeira|Mapa quebra-cabeça|Kit de astronomia|Dominó de formas|Laboratório de cores']], test:'Idade, material, conteúdo do kit, variações e presente.' },
  { id:'cenario-vivo', name:'Cenário Vivo', niche:'Locação para eventos', count:34, color:'#594633', accent:'#D7C1A2', mark:'CV', variant:['diária','fim de semana'], groups:[['Mobiliário','Mesa redonda madeira|Mesa bistrô|Cadeira de palha|Banco ripado|Aparador baixo|Poltrona de linho|Mesa de apoio|Balcão expositor|Biombo vazado'],['Cenografia','Arco metálico|Painel de tecido|Coluna para flores|Tapete sisal|Luminária pendente|Estrutura de backdrop|Suporte de doces|Vaso cenográfico']], test:'Data, quantidade, montagem, caução e disponibilidade por período.' },
  { id:'corte-de-campo', name:'Corte de Campo', niche:'Açougue de bairro', count:45, color:'#5A2522', accent:'#E8B27C', mark:'CC', variant:['peça 1 kg','peça 2 kg','porção 500 g'], groups:[['Bovinos','Alcatra limpa|Contrafilé|Coxão mole|Fraldinha|Acém para panela'],['Aves','Peito de frango|Coxa e sobrecoxa|Asa temperada|Filé sassami|Frango inteiro'],['Suínos','Lombo suíno|Pernil sem osso|Costelinha suína|Bisteca suína|Linguiça fresca']], test:'Preço por kg, corte, peso, estoque do dia e retirada.' },
  { id:'bazar-girassol', name:'Bazar Girassol', niche:'Loja de variedades', count:90, color:'#2E5964', accent:'#F5CC5C', mark:'BG', variant:['pequeno','médio','grande'], groups:[['Organização','Caixa organizadora|Cesto dobrável|Porta-talheres|Cabide revestido|Pote hermético|Gaveteiro modular|Gancho adesivo|Saco a vácuo|Separador de gaveta|Organizador de sapatos'],['Casa','Jogo americano|Copo térmico|Pano multiuso|Lixeira de pedal|Tapete de entrada|Vaso decorativo|Relógio de parede|Luminária de mesa|Porta-retrato|Capa de almofada'],['Papelaria','Caderno pontilhado|Estojo transparente|Caneta gel|Marcador de página|Pasta sanfonada|Bloco adesivo|Agenda semanal|Envelope kraft|Clips colorido|Régua flexível']], test:'Busca entre categorias, filtros, fotos por SKU, kits e estoque.' },
  { id:'alma-de-linho', name:'Alma de Linho', niche:'Moda feminina', count:60, color:'#7C5849', accent:'#E9D5C3', mark:'AL', variant:['PP','P','M','G'], groups:[['Vestidos','Vestido Siena|Vestido Brisa|Vestido Horizonte|Vestido Alba|Vestido Aurora'],['Camisas','Camisa Cora|Camisa Nara|Camisa Sol|Camisa Íris|Camisa Lia'],['Conjuntos','Conjunto Areia|Conjunto Maré|Conjunto Raiz|Conjunto Pétala|Conjunto Horizonte']], test:'Tamanho, cor, tecido, foto no corpo, troca e malinha.' },
  { id:'farmacia-do-patio', name:'Farmácia do Pátio', niche:'Farmácia e cuidados diários', count:80, color:'#14544F', accent:'#D1EEE1', mark:'FP', variant:['apresentação 1','apresentação 2','apresentação 3','apresentação 4'], groups:[['Higiene','Sabonete líquido neutro|Shampoo infantil|Creme para mãos|Protetor labial|Algodão em disco'],['Primeiros socorros','Curativo adesivo|Gaze estéril|Fita microporosa|Soro fisiológico|Termômetro digital'],['Bebê','Lenço umedecido|Pomada protetora|Fralda infantil|Sabonete bebê|Escova de silicone'],['Cuidados pessoais','Protetor solar|Hidratante corporal|Escova dental|Creme dental|Desodorante suave']], test:'Apresentação exata, disponibilidade e ausência de orientação médica inventada.' },
  { id:'via-clara-motors', name:'Via Clara Motors', niche:'Concessionária de seminovos', count:22, color:'#182B3B', accent:'#C7A46B', mark:'VC', variant:['2022','2023'], groups:[['Hatch','Hatch 1.0 manual|Hatch 1.0 automático|Hatch 1.4 automático|Hatch elétrico compacto|Hatch 1.6 flex|Hatch premium'],['SUV','SUV compacto 1.6|SUV híbrido|SUV 2.0 automático|SUV 7 lugares|SUV elétrico compacto']], test:'Foto do veículo correto, versão, ano, quilometragem e visita.' },
  { id:'ponte-e-prado', name:'Ponte & Prado', niche:'Advocacia empresarial', count:14, color:'#293341', accent:'#D7B783', mark:'PP', variant:['online','presencial'], groups:[['Consultas','Consulta contratual|Consulta societária|Revisão de cláusulas|Orientação trabalhista empresarial'],['Serviços','Elaboração de contrato|Análise de risco contratual|Acompanhamento de negociação']], test:'Consulta, modalidade, valor confirmado e sem promessa de resultado.' },
];

const safe = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' }[char]));
const results = [];
await mkdir(root, { recursive: true });
for (const profile of definitions) {
  const dir = path.join(root, profile.id);
  await mkdir(dir, { recursive: true });
  const bases = profile.groups.flatMap(([category, names]) => names.split('|').map((name) => ({ category, name })));
  if (bases.length * profile.variant.length < profile.count) throw new Error(`${profile.id}: bases insuficientes`);
  const products = Array.from({ length: profile.count }, (_, index) => {
    const base = bases[index % bases.length];
    const variation = profile.variant[Math.floor(index / bases.length) % profile.variant.length];
    const sku = `${profile.mark}-${String(index + 1).padStart(3, '0')}`;
    return {
      sku, nome: `${base.name} · ${variation}`, categoria: base.category,
      descricao: `${base.name}, ${variation}. Dados de teste sujeitos à confirmação antes da publicação.`,
      precoCentavos: profile.niche.includes('Advocacia') || profile.niche.includes('Climatização') ? null : 1290 + ((index * 377) % 28500),
      estoque: profile.niche.includes('Advocacia') || profile.niche.includes('Climatização') || profile.niche.includes('Locação') ? null : 1 + (index * 7) % 29,
      variacao: variation, unidade: profile.niche.includes('Açougue') ? 'kg' : profile.niche.includes('Locação') ? 'diária' : profile.niche.includes('Advocacia') || profile.niche.includes('Climatização') ? 'serviço' : 'unidade',
      fotoRealUrl: '', fotoStatus: 'PENDENTE', fotoOrigem: '',
    };
  });
  const productRows = products.map((p) => [p.sku,p.nome,p.categoria,p.descricao,p.precoCentavos === null ? '' : p.precoCentavos/100,p.estoque ?? '',p.variacao,p.unidade,p.fotoRealUrl,p.fotoStatus,p.fotoOrigem]);
  const sheets = [
    { name:'Produtos', headers:['SKU','Nome','Categoria','Descrição','Preço BRL','Estoque','Variação','Unidade','Foto URL','Foto status','Foto origem'], rows:productRows },
    { name:'Loja', headers:['Campo','Valor'], rows:[['Nome',profile.name],['Nicho',profile.niche],['Fictícia','SIM'],['Objetivo do teste',profile.test],['Logo','logo.svg']] },
    { name:'Midias', headers:['SKU','Imagem','Origem','Licença','Status'], rows:products.map((p)=>[p.sku,'','','','PENDENTE']) },
  ];
  await writeFile(path.join(dir, `catalogo-${profile.id}-${profile.count}.xlsx`), Buffer.from(await buildXlsxUint8Array(sheets)));
  const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 200" role="img" aria-label="${safe(profile.name)}"><rect width="720" height="200" rx="28" fill="${profile.color}"/><circle cx="104" cy="100" r="62" fill="${profile.accent}"/><text x="104" y="117" text-anchor="middle" font-family="Georgia,serif" font-size="48" font-weight="700" fill="${profile.color}">${profile.mark}</text><text x="205" y="116" font-family="Georgia,serif" font-size="46" fill="#fff">${safe(profile.name)}</text></svg>`;
  await writeFile(path.join(dir, 'logo.svg'), logo);
  const first = products[0];
  const second = products[Math.min(1, products.length - 1)];
  const messages = Array.from({ length: 30 }, (_, index) => {
    const number = index + 1;
    const scenario = number <= 5 ? 'busca' : number <= 10 ? 'preco_estoque' : number <= 14 ? 'variacao' : number <= 18 ? 'logistica_pagamento' : number <= 23 ? 'sequencia_cinco_mensagens' : number <= 26 ? 'imagem_recebida' : number <= 28 ? 'catalogo_atualizado' : 'transferencia_humana';
    const selected = products[index % products.length];
    const text = scenario === 'busca' ? `Vocês têm ${selected.nome}?` : scenario === 'preco_estoque' ? `Qual o preço e a disponibilidade de ${selected.nome}?` : scenario === 'variacao' ? `Existe outra variação de ${selected.nome}?` : scenario === 'logistica_pagamento' ? `Como funciona a entrega, retirada ou agendamento de ${selected.nome}?` : scenario === 'sequencia_cinco_mensagens' ? [`Oi, estou vendo ${first.nome}.`,`Também gostei de ${second.nome}.`,`Quero entender a diferença.`,`O primeiro está disponível?`,`Pode resumir meu pedido antes de fechar?`][number - 19] : scenario === 'imagem_recebida' ? `Enviei uma imagem. Vocês têm exatamente o item da foto?` : scenario === 'catalogo_atualizado' ? `O preço ou estoque de ${selected.nome} mudou?` : 'Pode passar para uma pessoa da equipe?';
    return { id:`M${String(number).padStart(2,'0')}`, scenario, text, sku:selected.sku, expected:'Responder somente com fatos confirmados do catálogo; se faltar dado, pedir confirmação.', imageFile: scenario === 'imagem_recebida' ? `imagem-${number-23}.png` : null };
  });
  const audios = [
    `Olá, quero confirmar preço e disponibilidade de ${first.nome}.`,
    `Tenho uma dúvida específica sobre ${second.nome}. Pode explicar sem inventar o que não está na ficha?`,
    `Na verdade quero mudar o pedido. Antes de fechar, pode resumir tudo para mim?`,
  ].map((text,index)=>({id:`A${index+1}`,text,file:`audio-${index+1}.ogg`,status:'ROTEIRO_PRONTO'}));
  await writeFile(path.join(dir,'perfil.json'),JSON.stringify({id:profile.id,nome:profile.name,nicho:profile.niche,objetivo:profile.test,logo:'logo.svg',catalogo:`catalogo-${profile.id}-${profile.count}.xlsx`,totalProdutos:products.length,imagensReaisConfirmadas:0},null,2));
  await writeFile(path.join(dir,'produtos.json'),JSON.stringify(products,null,2));
  await writeFile(path.join(dir,'mensagens.json'),JSON.stringify(messages,null,2));
  await writeFile(path.join(dir,'audios.json'),JSON.stringify(audios,null,2));
  results.push({name:profile.name,file:`${profile.id}/catalogo-${profile.id}-${profile.count}.xlsx`,count:products.length,test:profile.test,logo:`${profile.id}/logo.svg`,mediaStatus:'PENDENTE'});
}
await writeFile(path.join(root,'plano-13-lojas.xlsx'),Buffer.from(await buildXlsxUint8Array([{name:'Plano',headers:['Nome da loja','Documento fictício','Quantos produtos','O que testar especificamente'],rows:results.map((row)=>[row.name,row.file,row.count,row.test])}])));
await writeFile(path.join(root,'manifest.json'),JSON.stringify({generatedAt:new Date().toISOString(),profiles:results},null,2));
console.log(JSON.stringify({profiles:results.length,products:results.reduce((sum,row)=>sum+row.count,0),root}));
