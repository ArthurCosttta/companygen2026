export function formatReply(text) {
  const cleaned = String(text || '').replace(/\r/g, '').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\n\s*\n+/).map((part) => part.trim()).filter(Boolean);
  if (paragraphs.length <= 1) return [cleaned];
  if (paragraphs.length === 2) return paragraphs;
  return [paragraphs.slice(0, -1).join('\n\n'), paragraphs.at(-1)];
}
