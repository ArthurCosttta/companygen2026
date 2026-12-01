export function matchProductImageSuggestion({
  caption = '',
  filename = '',
  catalog = [],
} = {}) {
  const query = `${caption || ''} ${String(filename || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ')}`
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  const activeCatalog = (Array.isArray(catalog) ? catalog : []).filter((p) => p && p.active !== false);
  if (!query || activeCatalog.length === 0) {
    return { matched: false, candidate: null };
  }

  const tokens = query.split(/\s+/).filter((t) => t.length >= 3);
  if (tokens.length === 0) {
    return { matched: false, candidate: null };
  }

  let best = null;
  let bestScore = 0;
  for (const prod of activeCatalog) {
    const hay = `${prod.name || ''} ${prod.category || ''} ${prod.variation || ''} ${prod.sku || ''}`
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    let score = 0;
    for (const tk of tokens) {
      if (hay.includes(tk)) score += tk.length >= 5 ? 3 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = prod;
    }
  }

  if (!best || bestScore < 2) {
    return { matched: false, candidate: null };
  }

  return {
    matched: true,
    candidate: {
      sku: best.sku || best.id,
      name: best.name,
      variation: best.variation || 'Padrão',
      priceCents: Math.round(Number(best.priceCents || 0)),
    },
  };
}

/**
 * Gera áudio falado em PT-BR (base64 WAV/MP3) para responder clientes que enviam notas de voz no WhatsApp.
 * Usa OpenAI TTS se OPENAI_API_KEY estiver configurada, ou SAPI local do Windows (zero custo extra).
 */
