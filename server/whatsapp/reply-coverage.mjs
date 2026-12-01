function normalized(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function requiredReplyFacts(messageText) {
  const text = normalized(messageText);
  return {
    price: /\b(preco|valor|quanto custa|quanto e|cobram|custa)\b/.test(text),
    availability: /\b(disponibilidade|disponivel|agenda|agendar|estoque|tem horario|tem vaga)\b/.test(text),
    variation: /\b(variacao|variacoes|outra modalidade|outro tamanho|outra cor|outro modelo)\b/.test(text),
  };
}

export function quickReplyCoversQuestion(messageText, replyText) {
  const needed = requiredReplyFacts(messageText);
  const reply = normalized(replyText);
  if (needed.price && !(/r\$\s*\d|sob consulta|valor a confirmar|preco a confirmar/.test(reply))) return false;
  if (needed.availability && !(/disponib|agenda|horario a confirmar|estoque|vaga|prazo a confirmar/.test(reply))) return false;
  if (needed.variation && !(/variac|modalidade|tamanho|\bcor\b|modelo/.test(reply))) return false;
  return true;
}
