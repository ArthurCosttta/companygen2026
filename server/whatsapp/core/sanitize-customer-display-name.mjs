

export function sanitizeCustomerDisplayName(rawName = '', isSelfChat = false) {
  if (isSelfChat) return '';
  const clean = String(rawName || '').replace(/^~+/, '').trim();
  if (!clean) return '';
  if (
    /^(?:meu\s*n[uú]mero[:!\s]*|cliente\s*whatsapp|voc[eê]|you|eu|me|whatsapp|whatsapp\s*business|minha\s*(?:claro|vivo|tim|oi)|desconhecido|undefined|null)$/i.test(
      clean,
    )
  ) {
    return '';
  }
  if (/^[\d\s()+-.,:;!?]+$/.test(clean)) return '';
  const firstToken = clean.split(/\s+/)[0].replace(/[:!?,.;]+$/, '');
  if (!firstToken || firstToken.length < 2) return '';
  return firstToken;
}
