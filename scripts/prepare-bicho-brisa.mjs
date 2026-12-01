import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildXlsxUint8Array } from '../shared/xlsx/core.mjs';

const root = path.resolve('teste-companygen/bicho-e-brisa');
await mkdir(path.join(root, 'fotos'), { recursive: true });
const catalog = [
  ['BB-001','Ração Brisa Cães Adultos 3 kg','Rações','Ração seca para cães adultos, embalagem de 3 kg.',8990,18,'3 kg','produto'],
  ['BB-002','Ração Brisa Cães Adultos 10 kg','Rações','Ração seca para cães adultos, embalagem de 10 kg.',24990,7,'10 kg','produto'],
  ['BB-003','Ração Brisa Filhotes 3 kg','Rações','Ração seca para cães filhotes, embalagem de 3 kg.',9590,12,'3 kg','produto'],
  ['BB-004','Ração Brisa Gatos Adultos 3 kg','Rações','Ração seca para gatos adultos, embalagem de 3 kg.',9990,9,'3 kg','produto'],
  ['BB-005','Sachê Patê de Frango para Gatos 85 g','Alimentação','Alimento úmido para gatos, sabor frango, sachê de 85 g.',690,36,'85 g','produto'],
  ['BB-006','Petisco Biscoito de Abóbora 120 g','Alimentação','Petisco para cães, pacote de 120 g.',1790,20,'120 g','produto'],
  ['BB-007','Bola de Borracha Azul','Brinquedos','Bola de borracha para cães, tamanho médio.',2490,14,'médio','produto'],
  ['BB-008','Corda Trançada Verde','Brinquedos','Brinquedo de corda trançada para cães.',2990,11,'único','produto'],
  ['BB-009','Varinha de Plumas para Gatos','Brinquedos','Varinha interativa com plumas para gatos.',2290,0,'único','produto'],
  ['BB-010','Arranhador de Papelão Compacto','Brinquedos','Arranhador compacto de papelão para gatos.',4990,6,'compacto','produto'],
  ['BB-011','Shampoo Neutro Pet 500 ml','Higiene','Shampoo neutro para cães e gatos, frasco de 500 ml.',3690,13,'500 ml','produto'],
  ['BB-012','Condicionador Pet 500 ml','Higiene','Condicionador para cães, frasco de 500 ml.',3890,8,'500 ml','produto'],
  ['BB-013','Tapete Higiênico 30 unidades','Higiene','Pacote com 30 tapetes higiênicos para cães.',6490,10,'30 unidades','produto'],
  ['BB-014','Escova Macia Dupla Face','Higiene','Escova de pelos dupla face para cães e gatos.',3290,16,'único','produto'],
  ['BB-015','Coleira Ajustável Azul P','Acessórios','Coleira ajustável azul, tamanho P.',2690,12,'P','produto'],
  ['BB-016','Coleira Ajustável Azul M','Acessórios','Coleira ajustável azul, tamanho M.',2890,5,'M','produto'],
  ['BB-017','Banho para Cães Pequenos','Serviços','Banho para cães de pequeno porte, mediante agendamento.',7990,null,'pequeno porte','serviço'],
  ['BB-018','Tosa Higiênica','Serviços','Tosa higiênica mediante avaliação e agendamento.',null,null,'sob consulta','serviço'],
].map(([sku,nome,categoria,descricao,precoCentavos,estoque,variacao,tipo]) => ({
  sku,nome,categoria,descricao,precoCentavos,estoque,controlaEstoque:tipo==='produto',variacao,
  disponibilidade:tipo==='serviço'?'Agendamento':estoque===0?'Esgotado':'Disponível',foto:`fotos/${sku}.png`,tipo,
}));
const headers=['SKU','Nome','Categoria','Descrição','Preço em centavos','Estoque','Controla estoque','Variação','Disponibilidade','Caminho da foto','Tipo'];
const rows=catalog.map(p=>[p.sku,p.nome,p.categoria,p.descricao,p.precoCentavos??'sob consulta',p.estoque??'',p.controlaEstoque?'sim':'não',p.variacao,p.disponibilidade,p.foto,p.tipo]);
const xlsx=await buildXlsxUint8Array([{name:'Catalogo',headers,rows}]);
await writeFile(path.join(root,'catalogo.xlsx'),xlsx);
const logo=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 240" role="img" aria-label="Bicho e Brisa"><rect width="720" height="240" rx="46" fill="#173b35"/><circle cx="117" cy="120" r="73" fill="#f4d8a9"/><path d="M79 135c-20-35 2-64 22-53l16 21 16-21c20-11 42 18 22 53-12 22-29 34-38 40-9-6-26-18-38-40Z" fill="#173b35"/><circle cx="101" cy="119" r="5" fill="#f4d8a9"/><circle cx="133" cy="119" r="5" fill="#f4d8a9"/><path d="M111 139q6 8 12 0" fill="none" stroke="#f4d8a9" stroke-width="5" stroke-linecap="round"/><text x="224" y="127" fill="#fff9e9" font-size="59" font-family="Georgia,serif">Bicho &amp; Brisa</text><text x="226" y="169" fill="#f4d8a9" font-size="18" letter-spacing="6" font-family="Arial,sans-serif">CUIDADO PET</text></svg>`;
await writeFile(path.join(root,'logo.svg'),logo);
const ficha={schema:'companygen-test-store/1',nome:'Bicho & Brisa',nicho:'Pet shop, produtos e serviços',ficticio:true,
  descricao:'Loja fictícia de produtos pet e serviços de banho e tosa sob agendamento.',endereco:'Rua das Acácias, 120 — endereço fictício de teste',
  horario:'Seg a sáb, 09h às 18h — horário fictício',areaEntrega:'Bairro central — confirmar taxa e prazo',pagamento:['Pix','Cartão'],
  whatsappTeste:null,logo:'logo.svg',capa:'capa.png',catalogo:'catalogo.xlsx',itens:catalog};
await writeFile(path.join(root,'ficha-da-loja.json'),JSON.stringify(ficha,null,2));
await writeFile(path.join(root,'roteiro.md'),'# Bicho & Brisa — fatos de teste\n\nOs dados são fictícios. Não afirmar disponibilidade de agenda, prazo de entrega, taxa de frete ou preço da tosa sem confirmação. Item BB-009 está esgotado. BB-017 custa R$ 79,90; BB-018 é sob consulta. O WhatsApp de teste deve ser preenchido apenas quando a conversa controlada estiver identificada.\n');
const manifest={schema:'companygen-test-assets/1',files:{}};
for(const name of ['catalogo.xlsx','logo.svg','ficha-da-loja.json','roteiro.md']){
  const buf=await readFile(path.join(root,name));manifest.files[name]={bytes:buf.length,sha256:createHash('sha256').update(buf).digest('hex')};
}
manifest.skus=catalog.map(p=>({sku:p.sku,photo:p.foto}));
await writeFile(path.join(root,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({root,count:catalog.length,files:Object.keys(manifest.files)}));
