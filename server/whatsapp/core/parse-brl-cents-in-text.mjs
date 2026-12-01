

export function parseBrlCentsInText(text) {
  const found = [];
  const matches = String(text || '').matchAll(/R\$\s*(\d+(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{2})?)/gi);
  for (const m of matches) {
    const rawNum = m[1];
    const normalized = rawNum.includes(',')
      ? rawNum.replace(/\./g, '').replace(',', '.')
      : rawNum;
    const val = Number(normalized);
    if (Number.isFinite(val)) {
      found.push(Math.round(val * 100));
    }
  }
  return found;
}
