import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';

export function convertWhatsappPackToCg1({ publication, pack }) {
  const groups = ['padroes', 'especificasDaPagina', 'objecoes'];
  const all = groups.flatMap((group) => (Array.isArray(pack?.[group]) ? pack[group].map((item) => ({ group, item })) : []));
  if (all.length !== 30) throw new Error(`Pack WhatsApp precisa conter 30 mensagens; recebeu ${all.length}.`);
  const allowed = new Set(publication.allowedSkus);
  const messages = all.map(({ group, item }, i) => {
    const sku = item.midiaSku && allowed.has(String(item.midiaSku)) ? String(item.midiaSku) : null;
    const product = sku ? publication.products.find((entry) => entry.sku === sku) : null;
    const trigger = String(item.gatilho || item.objecaoCliente || `informações ${product?.name || 'loja'}`).trim().slice(0, 240);
    const objection = group === 'objecoes';
    const category = group === 'padroes' ? 'discovery' : objection ? 'recommendation' : 'campaign';
    let response = (Array.isArray(item.baloes) ? item.baloes : []).join('\n\n').trim();
    // Generated text may contain stale monetary claims or unpublished links. Resolve at reply time.
    response = response.replace(/https:\/\/\S+/gi, '{LINK}').replace(/R\$\s*[\d.,]+/gi, '{PRECO}');
    if (!response) response = 'Posso ajudar com sua pergunta?';
    const pageLink = String(item.link || '').trim();
    const publishedUrls = new Set((publication.pages || []).map((page) => String(page.url || '')));
    if (pageLink && publishedUrls.has(pageLink) && !response.includes('{LINK}')) response += '\n\nVeja na página: {LINK}';
    if (product && !response.includes('{PRODUTO}') && /pre[çc]o|valor/i.test(trigger)) response += '\n\n{PRODUTO}: {PRECO}.';
    return {
      id: `cg1_${group}_${i + 1}`, titulo: String(item.id || `${group} ${i + 1}`).slice(0, 240),
      category, objective: objection ? 'Responder à objeção com dados confirmados' : 'Atender dúvida de entrada',
      triggers: [trigger], sampleCustomerTrigger: trigger, mode: 'inbound', event: 'incoming_message',
      pageId: 'vitrine', skus: product ? [product.sku] : [], promotionId: null,
      requiredContext: [], variables: Array.from(new Set([...response.matchAll(/\{(NOME|PRODUTO|PRECO|LINK|PEDIDO)\}/g)].map((match) => match[1]))),
      response: response.slice(0, 4000), expectedReply: 'Receber orientação e próximo passo', delivery: 'flow',
    };
  });
  const whatsappDoc = { schemaVersion: 'cg/1.0', storeId: publication.storeId, publicationRevision: publication.publicationRevision, catalogRevision: publication.catalogRevision, messages };
  const result = validateCg1Artifact('whatsapp', whatsappDoc);
  if (!result.ok) throw new Error(`Pack WhatsApp CG1 inválido: ${JSON.stringify(result.errors.slice(0, 3))}`);
  return whatsappDoc;
}
