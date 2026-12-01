

export function isValidProductMediaUrl(rawUrl = '') {
  const raw = String(rawUrl || '').trim();
  if (!raw || raw.length < 8) return false;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(raw)) return true;
  if (/^\/(?:media|api\/store-molde)\/[^\s]+$/i.test(raw)) return true;
  if (/^https?:\/\/[^\s]+$/i.test(raw)) {
    // Ignora URLs obviamente truncadas sem extensão/query ou terminadas em barra de diretório vazia
    if (raw.endsWith('/')) return false;
    return true;
  }
  return false;
}
