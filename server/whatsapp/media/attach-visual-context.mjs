import { normalizeText } from '../normalize-text.mjs';
import { readVisualDescription } from './read-visual-description.mjs';

export function attachVisualContext(messageText = '', threadMemory = null, nowMs = Date.now()) {
  const text = String(messageText || '').trim();
  if (readVisualDescription(text)) return text;
  if (/\[Imagem (?:não identificada|do cliente não pôde ser carregada)\]|\[Cliente enviou uma (?:imagem|foto)\]/i.test(text)) return text;
  const question = normalizeText(text);
  if (!/\b(o que e|que e|o que tem|e agora|isso|essa foto|esta foto|essa imagem|esta imagem|que objeto|qual objeto)\b/.test(question)) return text;
  const visual = threadMemory?.lastVisual;
  const seenAt = Date.parse(visual?.at || '');
  if (!visual?.description || !Number.isFinite(seenAt) || nowMs - seenAt > 10 * 60_000) return text;
  const explicitPhotoReference = /\b(foto|imagem|objeto)\b/.test(question);
  const itemAt = Date.parse(threadMemory?.lastItem?.at || '');
  if (!explicitPhotoReference && Number.isFinite(itemAt) && itemAt > seenAt) return text;
  return `${text}\n[Imagem identificada]: "${String(visual.description).slice(0, 800)}"`;
}
