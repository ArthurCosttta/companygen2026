export function buildVisionContent(messageText, images = []) {
  const text = String(messageText || 'O que aparece nestas imagens?')
    .replace(/\[Descri[çc][aã]o visual da foto enviada\]:[^\n]*/gi, '').trim().slice(0, 800);
  const content = [{ type: 'text', text }];
  for (const raw of images.slice(0, 3)) {
    const value = String(raw || '').trim();
    if (value) content.push({ type: 'image_url', image_url: { url: value.startsWith('data:image/') ? value : `data:image/jpeg;base64,${value}` } });
  }
  return content;
}
