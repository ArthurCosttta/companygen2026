import { normalizeText } from './normalize-text.mjs';
import { resolveItem } from './resolve-item.mjs';
import { confirmedPrice } from './confirmed-price.mjs';
import { quickReplyCoversQuestion } from './reply-coverage.mjs';

// The library is a source of approved wording, never a source of unverified facts.
export function selectLibraryMessage({ messageText, templates = [], products = [], profile = {}, publication = null, customerName = '' }) {
  const query = normalizeText(messageText);
  if (!query || !templates.length) return null;
  const item = resolveItem(messageText, products);
  const words = new Set(query.split(' '));
  const asksSpecificFact = /\b(preco|valor|quanto|horario|agenda|disponivel|estoque|prazo|entrega|frete|como funciona|o que inclui)\b/.test(query);
  let best = null;
  for (const template of templates) {
    if (template.enabledInBot === false || template.enabled === false || template.ativo === false) continue;
    if (template.status && !['approved', 'active'].includes(template.status)) continue;
    if (template.publicationRevision && publication?.publicationRevision && template.publicationRevision !== publication.publicationRevision) continue;
    const refs = (template.skuRefs || []).map(String);
    if (item && refs.length && !refs.includes(String(item.sku || item.id))) continue;
    if (item && asksSpecificFact && !refs.length && template.source === 'whatsapp_flow') continue;
    if (!item && refs.length && asksSpecificFact) continue;
    const raw = String(template.resposta || template.body || '').trim();
    if (!raw) continue;
    if (/\{(?:PRODUTO|PRECO)\}/.test(raw) && !item) continue;
    if (raw.includes('{LINK}') && !publication?.pages?.[0]?.url) continue;
    const triggers = (template.gatilhos || template.triggers || []).map(normalizeText).filter(Boolean);
    let score = 0;
    for (const trigger of triggers) {
      if (trigger === query) score = Math.max(score, 100 + trigger.length);
      else if (trigger.length >= 5 && query.includes(trigger)) score = Math.max(score, 30 + trigger.length);
      else {
        const tokens = trigger.split(' ').filter((word) => word.length >= 4);
        if (tokens.length >= 2 && tokens.every((word) => words.has(word))) score = Math.max(score, 15 + tokens.length);
      }
    }
    if (!score || score <= (best?.score || 0)) continue;
    const storeName = String(profile?.business?.name || publication?.store?.name || 'a loja');
    const publishedUrl = publication?.pages?.[0]?.url || '';
    const price = item && confirmedPrice(item)
      ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.priceCents / 100)
      : 'sob consulta';
    const replyText = raw
      .replace(/\{(?:NOME|nome_cliente)\}/g, customerName && customerName !== 'Cliente WhatsApp' ? customerName : 'Cliente')
      .replace(/\{nome_loja\}/gi, storeName)
      .replace(/\{PRODUTO\}/g, item?.name || '')
      .replace(/\{PRECO\}/g, price)
      .replace(/\{LINK\}/g, publishedUrl)
      .replace(/\{PEDIDO\}/g, '')
      .trim();
    if (!replyText || /\{(?:PRODUTO|PRECO|LINK|PEDIDO)\}/.test(replyText)) continue;
    if (!quickReplyCoversQuestion(messageText, replyText)) continue;
    if (asksSpecificFact && !item && !refs.length && !/(horario|endereco|entrega|frete|pix|cartao|contato|servicos)/.test(normalizeText(template.titulo || template.title))) continue;
    best = { score, replyText, templateId: template.id, item, mediaItems: [] };
  }
  return best;
}
