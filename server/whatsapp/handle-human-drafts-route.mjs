import path from 'node:path';

export async function handleHumanDraftsRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { user, directory, readJson, send, ApiError, loadProfileState, readJsonFile, classifyAndRespondWithLocalAi } = ctx;

  // Sugestão da fila humana usa o mesmo contexto factual do atendimento.
  if (pathname === '/api/whatsapp/ai/human-drafts') {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 64 * 1024);
    const { current } = await loadProfileState(user, directory);
    const profile = current?.data || {};
    const diskSkus = await readJsonFile(path.join(directory, 'skus.json'), []);
    const lastMessage = String(body?.lastMessage || '').trim();
    if (!lastMessage) {
      send(res, 200, { ok: true, drafts: [] });
      return true;
    }
    const outcome = await classifyAndRespondWithLocalAi({
      profile, diskSkus, messageText: lastMessage,
      customerName: String(body?.customerName || 'Cliente').trim(),
      skipGlm: true, skipOllama: true,
    });
    const pixKey = String(profile?.payment?.pixKey || profile?.delivery?.pixKey || '').trim();
    const followUp = pixKey && /\bpix\b/i.test(lastMessage)
      ? `Se preferir pagar via Pix, a chave confirmada da loja é ${pixKey}. Confira o destinatário antes de concluir.`
      : 'Se quiser, posso confirmar os detalhes com a equipe antes de você decidir.';
    send(res, 200, { ok: true, drafts: [{
      id: 'copilot-store-context', label: 'Responder com dados da loja', text: outcome.replyText,
    }, {
      id: 'copilot-follow-up', label: pixKey && /\bpix\b/i.test(lastMessage) ? 'Enviar Pix confirmado' : 'Confirmar com a equipe', text: followUp,
    }] });
    return true;
  }
  return false;
}
