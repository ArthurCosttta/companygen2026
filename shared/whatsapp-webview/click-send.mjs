export function buildWebviewClickSendScript(replyJobId = '', expectedText = '') {
  const safeJobId = JSON.stringify(String(replyJobId || ''));
  const safeExpectedText = JSON.stringify(String(expectedText || ''));
  return `(async () => {
    const replyJobId = ${safeJobId};
    const expectedText = ${safeExpectedText};
    const st = (window.__cgWaResponderState = window.__cgWaResponderState || { sentJobIds: {} });
    if (!st.sentJobIds) st.sentJobIds = {};
    try { st.sentJobIds = { ...JSON.parse(localStorage.getItem('cg-wa-sent-jobs') || '{}'), ...st.sentJobIds }; } catch {}
    const persistJobs = () => {
      try {
        const recent = Object.entries(st.sentJobIds).slice(-400);
        localStorage.setItem('cg-wa-sent-jobs', JSON.stringify(Object.fromEntries(recent)));
      } catch {}
    };
    const mainEl = document.querySelector('#main');
    const footer = mainEl?.querySelector('footer') || document;
    const composer =
      footer.querySelector('div[contenteditable="true"][data-lexical-editor="true"]') ||
      footer.querySelector('div[contenteditable="true"][data-tab="10"]') ||
      footer.querySelector('[role="textbox"][contenteditable="true"]') ||
      footer.querySelector('div[contenteditable="true"]');
    const normalizeText = (raw) => String(raw || '')
      .normalize('NFKD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .replace(/[\\u200e\\u200f\\u202a-\\u202e]/g, '')
      .replace(/[*_~\\x60"'.,!?;:()\\[\\]{}]/g, ' ')
      .replace(/\\s+/g, ' ').trim().toLowerCase();
    if (replyJobId && st.sentJobIds[replyJobId]) {
      if (st.sentJobIds[replyJobId] === 'confirmed') return { ok: true, method: 'dedup_confirmed' };
      const matching = Array.from(mainEl?.querySelectorAll('.message-out') || []).some((node) =>
        normalizeText(node.querySelector('[data-testid="selectable-text"], .selectable-text')?.textContent || node.textContent || '').includes(normalizeText(expectedText)));
      if (matching) {
        st.sentJobIds[replyJobId] = 'confirmed';
        persistJobs();
        return { ok: true, method: 'outgoing_bubble_reconciled' };
      }
      return { ok: false, uncertain: true, error: 'delivery_unconfirmed' };
    }
    if (expectedText && normalizeText(composer?.innerText || composer?.textContent) !== normalizeText(expectedText)) {
      return { ok: false, error: 'composer_text_mismatch', hasComposerText: Boolean(composer?.textContent) };
    }
    const sendBtn =
      footer.querySelector('[data-icon="wds-ic-send-filled"]')?.closest('button, [role="button"]') ||
      footer.querySelector('[data-icon="send"]')?.closest('button, [role="button"]') ||
      footer.querySelector('[data-icon="wds-ic-send-filled"]') ||
      footer.querySelector('[data-icon="send"]') ||
      footer.querySelector('button[aria-label*="Enviar" i], [role="button"][aria-label*="Enviar" i]') ||
      footer.querySelector('button[aria-label*="Send" i], [role="button"][aria-label*="Send" i]') ||
      footer.querySelector('[data-testid="compose-btn-send"]') ||
      footer.querySelector('button[data-testid="send"]');
    if (sendBtn) {
      const outgoing = () => Array.from(mainEl?.querySelectorAll('.message-out, [data-testid="msg-container"].message-out') || []);
      const before = new Set(outgoing());
      const beforeIds = new Set(outgoing().map((node) => node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id')).filter(Boolean));
      if (replyJobId) { st.sentJobIds[replyJobId] = 'pending'; persistJobs(); }
      try { sendBtn.click(); } catch {
        if (replyJobId) { delete st.sentJobIds[replyJobId]; persistJobs(); }
        return { ok: false, error: 'send_click_failed' };
      }
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const confirmed = outgoing().some((node) => {
          const id = node.getAttribute('data-id') || node.closest('[data-id]')?.getAttribute('data-id');
          const text = node.querySelector('[data-testid="selectable-text"], .selectable-text')?.textContent || node.textContent || '';
          return normalizeText(text).includes(normalizeText(expectedText)) && (!before.has(node) || (id && !beforeIds.has(id)));
        });
        if (confirmed) {
          if (replyJobId) { st.sentJobIds[replyJobId] = 'confirmed'; persistJobs(); }
          return { ok: true, method: 'outgoing_bubble_confirmed' };
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return { ok: false, uncertain: true, error: 'delivery_unconfirmed' };
    }
    const hasText = String(composer?.innerText || composer?.textContent || '').trim().length > 0;
    return { ok: false, hasComposerText: hasText, error: 'Botão enviar não encontrado' };
  })()`;
}
