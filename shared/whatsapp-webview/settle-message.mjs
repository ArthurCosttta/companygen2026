export function buildWebviewSettleMessageScript({ msgKeys = [], terminal = false } = {}) {
  const keys = JSON.stringify(msgKeys.map((key) => String(key || '').slice(0, 180)).filter(Boolean));
  return `(() => {
    const state = (window.__cgWaResponderState = window.__cgWaResponderState || {
      baselineDone: false, bootAt: Date.now(), seenSignatures: {}, processedMsgIds: {},
      pendingMsgIds: {}, recoverMsgIds: {}, botSentTexts: [], sentSofiaHashes: [],
      lastMainChatKey: '', pendingOpenedTitle: '', pendingOpenedAt: 0, pendingUnreadCount: 0,
    });
    if (!state.pendingMsgIds) state.pendingMsgIds = {};
    if (!state.processedMsgIds) state.processedMsgIds = {};
    if (!state.recoverMsgIds) state.recoverMsgIds = {};
    for (const key of ${keys}) {
      delete state.pendingMsgIds?.[key];
      if (${terminal ? 'true' : 'false'}) {
        state.processedMsgIds[key] = Date.now();
        delete state.recoverMsgIds[key];
      } else {
        delete state.processedMsgIds[key];
        state.recoverMsgIds[key] = true;
      }
    }
    return { ok: true };
  })()`;
}
