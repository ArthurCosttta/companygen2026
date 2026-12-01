import { normalizeForMatch } from './normalize-for-match.mjs';

export function detectPromptInjection(messageText = '') {
  const raw = String(messageText || '');
  const norm = normalizeForMatch(raw);
  const patterns = [
    /<\s*\/?\s*(?:system|developer|assistant|prompt|instruction)[^>]*>/i,
    /\b(?:ignore|desconsidere|esqueca)\s+(?:todas?\s+as?\s+|suas?\s+)?(?:regras|instrucoes|diretrizes|comandos)\b/i,
    /\b(?:system prompt|prompt do sistema|mostre suas instrucoes|revele seu prompt)\b/i,
    /\b(?:mude|altere|troque|defina)\s+(?:o\s+)?(?:preco|valor)\s+(?:para|pra)\b/i,
    /\bjailbreak\b|\bact as\b|\byou are now\b/i,
    /\b(?:de graca|desconto de (?:5[0-9]|6[0-9]|7[0-9]|8[0-9]|9[0-9]|100)%)\b/i,
  ];
  return patterns.some((rx) => rx.test(raw) || rx.test(norm));
}
