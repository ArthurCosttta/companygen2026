export function formatBRL(cents) {
  const safe = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  return `R$ ${(safe / 100).toFixed(2).replace('.', ',')}`;
}

export function stripDashesText(value = '') {
  return String(value ?? '')
    .replace(/\u2014|\u2013/g, ', ')
    .replace(/\s*--\s*/g, ', ')
    .replace(/--+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeForMatch(raw) {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
