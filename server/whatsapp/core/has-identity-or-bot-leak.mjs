import { normalizeForMatch } from './normalize-for-match.mjs';

export function hasIdentityOrBotLeak(replyText, storeName) {
  const norm = normalizeForMatch(replyText);
  if (!norm) return true;
  if (/\b(?:inteligencia artificial|modelo de linguagem|language model|como uma ia|sou um robo|sou uma ia|qwen|openai|chatgpt)\b/.test(norm)) {
    return true;
  }
  if (storeName) {
    const normStore = normalizeForMatch(storeName);
    const storeMention = norm.match(/\b(?:da loja|da empresa|aqui e da)\s+([a-z0-9\s]{3,30})/i);
    if (storeMention && normStore && !normalizeForMatch(storeMention[1]).includes(normStore) && !normStore.includes(normalizeForMatch(storeMention[1]))) {
      return true;
    }
  }
  return false;
}
