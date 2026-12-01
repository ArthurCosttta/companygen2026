

export function isShortClosingConfirmation(text = '', recentAssistantMessages = []) {
  const clean = String(text || '').trim();
  if (!/^(sim|pode|pode\s+prosseguir|prosseguir|fechado|ok|okay|beleza|manda|quero|confirmo|bora|isso|perfeito|t[aá]\s*bom)(?:[\s,!.]*(?:pode\s+)?(?:prosseguir|seguir|fechar|mandar|confirmar|sim|ok))*[!.\s]*$/i.test(clean)) {
    return false;
  }
  return (recentAssistantMessages || []).some((m) =>
    /(posso seguir|confirma o endere[çc]o|forma de pagamento|pix|entrega ou retirada|fechar o pedido)/i.test(String(m || '')),
  );
}
