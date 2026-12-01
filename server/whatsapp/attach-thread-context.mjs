import { normalizeText } from './normalize-text.mjs';

export function attachThreadContext(messageText = '', threadMemory = null, nowMs = Date.now()) {
  const text = String(messageText || '').trim();
  const query = normalizeText(text);
  const lastItem = String(threadMemory?.lastItem?.name || '').trim();
  if (!lastItem || !query || query.length > 160) return text;
  if (/\[(?:Imagem identificada|Imagem não identificada)\]/i.test(text)) return text;
  if (/\b(foto|imagem|objeto)\b/.test(query)) return text;
  const itemAt = Date.parse(threadMemory?.lastItem?.at || '');
  if (!Number.isFinite(itemAt) || nowMs - itemAt > 24 * 60 * 60_000) return text;
  if (!/\b(esse|essa|isso|dele|dela|ele|ela|o mesmo|a mesma|como funciona|quanto custa|qual valor|tem horario|tem vaga|pode agendar|mais detalhes)\b/.test(query)) return text;
  if (normalizeText(text).includes(normalizeText(lastItem))) return text;
  return `${text}\n[Item da conversa anterior]: ${lastItem}`;
}
