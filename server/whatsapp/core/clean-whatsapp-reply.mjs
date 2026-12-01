

export function cleanWhatsappReply(text) {
  return String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/\(\s*SKU[:\s-]*[A-Za-z0-9_.-]+\s*\)/gi, '')
    .replace(/\bSKU[:\s#-]*[A-Za-z0-9_.-]+\b/gi, '')
    .replace(/\[ACAO_[^\]]+\]/gi, '')
    .replace(/,?\s*\bmeu\s*n[uú]mero\s*:?\s*!*/gi, '')
    .replace(/\s+--+\s+/g, ', ')
    .replace(/--+/g, ', ')
    .replace(/\s+—\s+/g, ', ')
    .replace(/—/g, ', ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
