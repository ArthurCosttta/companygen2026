import path from 'node:path';
import { CREDIT_ACTION_COSTS, getCreditBalance, refundCredits } from '../access-and-checkout.mjs';
import { serializeForDir } from './serialize-dir.mjs';

export async function handleRefundRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { user, directory, readJson, send, ApiError, readJsonFile, atomicWriteJson } = ctx;

  // 3b-ii. POST /api/whatsapp/ai/refund-failed-send (QA13-08: falha no envio WhatsApp = 0 cobrança)
  if (pathname === '/api/whatsapp/ai/refund-failed-send') {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 16 * 1024);
    const referenceId = String(body?.referenceId || '').trim();
    if (!referenceId || referenceId.length > 120) {
      throw new ApiError(400, 'Informe o referenceId do débito para estorno.');
    }
    const maxRefund = CREDIT_ACTION_COSTS.glm_whatsapp || 0.1;
    const requestedAmount = Number(body?.amount);
    const amount = Number.isFinite(requestedAmount) && requestedAmount > 0
      ? Math.min(maxRefund, requestedAmount)
      : maxRefund;

    const refundedIdsPath = path.join(directory, '_whatsapp_failed_send_refunds.json');
    const refundOutcome = await serializeForDir(directory, async () => {
      const refundedIds = await readJsonFile(refundedIdsPath, []);
      const list = Array.isArray(refundedIds) ? refundedIds : [];
      if (list.includes(referenceId)) {
        const currentBal = await getCreditBalance({ user, bearer: user?.bearer, directory, readJsonFile }).catch(() => 0);
        return { ok: true, duplicate: true, refunded: 0, balanceAfter: currentBal };
      }
      const resRefund = await refundCredits({
        user,
        directory,
        action: 'glm_whatsapp',
        amount,
        metadata: {
          reason: String(body?.reason || 'whatsapp_send_failed').slice(0, 80),
          referenceId,
        },
        readJsonFile,
        atomicWriteJson,
      });
      if (resRefund?.ok) {
        list.push(referenceId);
        await atomicWriteJson(refundedIdsPath, list.slice(-300));
      }
      return resRefund;
    });

    send(res, 200, {
      ok: Boolean(refundOutcome?.ok),
      duplicate: Boolean(refundOutcome?.duplicate),
      refunded: Number(refundOutcome?.refunded || 0),
      balanceAfter: refundOutcome?.balanceAfter,
    });
    return true;
  }
  return false;
}
