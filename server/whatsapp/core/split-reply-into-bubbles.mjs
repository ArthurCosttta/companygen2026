

export function splitReplyIntoBubbles(replyText = '', mediaItems = []) {
  const clean = String(replyText || '').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length >= 2) {
    return [paragraphs[0], paragraphs.slice(1).join('\n\n')].slice(0, 2);
  }
  return [clean];
}
