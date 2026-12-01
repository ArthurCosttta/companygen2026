

export function normalizeBrWhatsappCore(raw = '') {
  const d = String(raw || '').replace(/\D+/g, '');
  if (!d) return '';
  if (d.startsWith('55') && d.length === 13 && d[4] === '9') {
    return `55${d.slice(2, 4)}${d.slice(5)}`;
  }
  if (!d.startsWith('55') && d.length === 11 && d[2] === '9') {
    return `55${d.slice(0, 2)}${d.slice(3)}`;
  }
  return d;
}
