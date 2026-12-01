export function buildWebviewSendScript({
  chatTitle = '',
  text = '',
  typingDurationMs = 0,
  replyJobId = '',
  preferNativeHumanTyping = false,
}) {
  const safeChatTitle = JSON.stringify(String(chatTitle || ''));
  const safeText = JSON.stringify(String(text || ''));
  const safeTypingMs = Math.max(0, Math.min(11000, Number(typingDurationMs) || 0));
  const safeJobId = JSON.stringify(String(replyJobId || ''));
  const safeNative = Boolean(preferNativeHumanTyping);
  return `(async () => {
    const targetTitle = ${safeChatTitle};
    const replyText = ${safeText};
    const typingMs = ${safeTypingMs};
    const replyJobId = ${safeJobId};
    const preferNative = ${safeNative};
    if (!replyText.trim()) return { ok: false, error: 'Resposta vazia' };

    const normalizeText = (raw) =>
      String(raw || '')
        .normalize('NFKD')
        .replace(/[\\u0300-\\u036f]/g, '')
        .replace(/[\\u200e\\u200f\\u202a-\\u202e]/g, '')
        .replace(/[*_~\\x60"'.,!?;:()\\[\\]{}]/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim()
        .toLowerCase();

    const hashTextSimple = (raw) => {
      const s = normalizeText(raw);
      let h = 2166136261;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = (h * 16777619) >>> 0;
      }
      return s ? (h.toString(16) + ':' + s.length) : '';
    };

    if (!window.__cgWaResponderState) {
      window.__cgWaResponderState = {
        baselineDone: true,
        seenSignatures: {},
        processedMsgIds: {},
        processedTextHashes: {},
        sentJobIds: {},
        botSentTexts: [],
        sentSofiaHashes: [],
        lastMainChatKey: '',
        pendingOpenedTitle: '',
        pendingOpenedAt: 0,
        pendingUnreadCount: 0,
      };
    }
    const st = window.__cgWaResponderState;
    if (!st.sentJobIds) st.sentJobIds = {};
    if (!Array.isArray(st.sentSofiaHashes)) st.sentSofiaHashes = [];
    if (replyJobId && st.sentJobIds[replyJobId]) {
      return { ok: true, method: 'dedup_job_id' };
    }
    st.botSentTexts.push({ norm: normalizeText(replyText), raw: replyText, ts: Date.now() });
    st.sentSofiaHashes.push({ hash: hashTextSimple(replyText), norm: normalizeText(replyText), ts: Date.now() });
    if (st.sentSofiaHashes.length > 50) st.sentSofiaHashes = st.sentSofiaHashes.slice(-50);

    const mainEl = document.querySelector('#main');
    const getHeaderTitle = () => {
      if (!mainEl) return '';
      const header = mainEl.querySelector('header');
      if (!header) return '';
      const directTestId = header.querySelector('[data-testid="conversation-info-header-chat-title"]');
      if (directTestId) {
        const nested = directTestId.querySelector('span[title], span[dir="auto"]');
        const txt = String(
          nested?.getAttribute('title') ||
            nested?.textContent ||
            directTestId.getAttribute('title') ||
            directTestId.textContent ||
            '',
        ).trim();
        if (txt) return txt;
      }
      const span =
        header.querySelector('span[dir="auto"][title]') ||
        header.querySelector('span[dir="auto"]:not([data-testid="selectable-text"])') ||
        header.querySelector('span[title]');
      return String(span?.getAttribute('title') || span?.textContent || '').trim();
    };

    const currentTitle = getHeaderTitle();
    if (targetTitle && normalizeText(currentTitle) !== normalizeText(targetTitle)) {
      const paneSide = document.querySelector('#pane-side');
      if (paneSide) {
        const rows = Array.from(paneSide.querySelectorAll('[role="row"], [role="listitem"], [data-testid="cell-frame-container"]'));
        for (const row of rows) {
          const span =
            row.querySelector('[data-testid="cell-frame-title"] span[title]') ||
            row.querySelector('[data-testid="cell-frame-title"] span[dir="auto"]') ||
            row.querySelector('span[title][dir="auto"], span[title]');
          const title = String(span?.getAttribute('title') || span?.textContent || '').trim();
          if (title && normalizeText(title) === normalizeText(targetTitle)) {
            const clickable =
              row.querySelector('[data-testid="cell-frame-container"]') ||
              row.querySelector('[tabindex="-1"]') ||
              row.querySelector('[role="gridcell"]') ||
              row;
            const evtInit = { bubbles: true, cancelable: true, view: window };
            clickable.dispatchEvent(new MouseEvent('mousedown', evtInit));
            clickable.dispatchEvent(new MouseEvent('mouseup', evtInit));
            clickable.dispatchEvent(new MouseEvent('click', evtInit));
            return { ok: false, switchedChat: true };
          }
        }
      }
      return { ok: false, error: 'Conversa alvo não localizada no WhatsApp Web.' };
    }

    const footer = mainEl?.querySelector('footer') || document;
    const composer =
      footer.querySelector('div[contenteditable="true"][data-lexical-editor="true"]') ||
      footer.querySelector('div[contenteditable="true"][data-tab="10"]') ||
      footer.querySelector('[role="textbox"][contenteditable="true"]') ||
      footer.querySelector('div[contenteditable="true"]');

    if (!composer) {
      return { ok: false, error: 'Caixa de mensagem do WhatsApp Web indisponível.' };
    }

    composer.focus();
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(composer);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {}

    if (preferNative) {
      try {
        composer.click();
        composer.focus();
        const existingNorm = normalizeText(composer.innerText || composer.textContent || '');
        if (existingNorm.length > 0) {
          document.execCommand('selectAll');
          document.execCommand('delete');
        }
      } catch {}
      const remainingNorm = normalizeText(composer.innerText || composer.textContent || '');
      return {
        ok: false,
        needsNativeInsert: true,
        ...(remainingNorm.length > 0 ? { composerStillHasText: true } : {}),
      };
    }

    let inserted = false;
    try {
      const words = replyText.split(/(\\s+)/).filter(Boolean);
      const chunkSize = Math.max(2, Math.ceil(words.length / Math.min(18, Math.max(4, Math.floor(typingMs / 350)))));
      const chunks = [];
      for (let i = 0; i < words.length; i += chunkSize) {
        chunks.push(words.slice(i, i + chunkSize).join(''));
      }
      const stepDelay = chunks.length > 1 && typingMs > 0 ? Math.max(120, Math.floor(typingMs / chunks.length)) : 0;

      for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
        const chunk = chunks[cIdx];
        const lines = chunk.split(/\\r?\\n/);
        let chunkOk = true;
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i]) {
            const okExec = document.execCommand('insertText', false, lines[i]);
            if (!okExec) chunkOk = false;
          }
          if (i < lines.length - 1) {
            composer.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: true, bubbles: true }),
            );
          }
        }
        if (!chunkOk && cIdx === 0) break;
        if (stepDelay > 0 && cIdx < chunks.length - 1) {
          await new Promise((r) => setTimeout(r, stepDelay));
        }
      }
      inserted = normalizeText(composer.innerText || composer.textContent || '').length > 0;
    } catch {}

    let sendBtn = null;
    const findSendButton = () => {
      const byIcon =
        footer.querySelector('[data-icon="wds-ic-send-filled"]')?.closest('button, [role="button"]') ||
        footer.querySelector('[data-icon="send"]')?.closest('button, [role="button"]') ||
        footer.querySelector('[data-icon="wds-ic-send-filled"]') ||
        footer.querySelector('[data-icon="send"]');
      if (byIcon) return byIcon;
      return (
        footer.querySelector('button[aria-label*="Enviar" i], [role="button"][aria-label*="Enviar" i]') ||
        footer.querySelector('button[aria-label*="Send" i], [role="button"][aria-label*="Send" i]') ||
        footer.querySelector('[data-testid="compose-btn-send"]') ||
        footer.querySelector('button[data-testid="send"]')
      );
    };

    const getComposerNorm = () => normalizeText(composer.innerText || composer.textContent || '');
    const replyHeadNorm = normalizeText(replyText).slice(0, 24);

    if (inserted) {
      for (let i = 0; i < 7; i += 1) {
        await new Promise((r) => setTimeout(r, 90));
        sendBtn = findSendButton();
        if (sendBtn) break;
      }
      if (!sendBtn) {
        try {
          composer.focus();
          document.execCommand('selectAll');
          document.execCommand('delete');
        } catch {}
        await new Promise((r) => setTimeout(r, 60));
        inserted = getComposerNorm().length > 0;
      }
    }

    if (!inserted && getComposerNorm().length === 0) {
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', replyText);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        composer.dispatchEvent(pasteEvt);
        await new Promise((r) => setTimeout(r, 90));
        inserted = getComposerNorm().length > 0;
      } catch {}
      if (inserted && !sendBtn) {
        for (let i = 0; i < 6; i += 1) {
          await new Promise((r) => setTimeout(r, 90));
          sendBtn = findSendButton();
          if (sendBtn) break;
        }
      }
    } else if (getComposerNorm().length > 0 && !sendBtn) {
      sendBtn = findSendButton();
      inserted = true;
    }

    if (inserted && getComposerNorm() !== normalizeText(replyText)) {
      return { ok: false, needsNativeInsert: true, error: 'composer_text_mismatch' };
    }
    if (inserted && sendBtn) {
      if (replyJobId) st.sentJobIds[replyJobId] = Date.now();
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 150));
      const remaining = getComposerNorm().length;
      if (remaining > 0) {
        const retryBtn = findSendButton();
        if (retryBtn) retryBtn.click();
      }
      return { ok: true, method: 'send_button' };
    }

    const leftoverNorm = getComposerNorm();
    if (leftoverNorm.length > 0 && replyHeadNorm && leftoverNorm.includes(replyHeadNorm)) {
      return { ok: false, composerAlreadyHasText: true };
    }

    try {
      composer.focus();
      document.execCommand('selectAll');
      document.execCommand('delete');
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
    if (getComposerNorm().length > 0) {
      return { ok: false, needsNativeInsert: true, composerStillHasText: true };
    }
    return { ok: false, needsNativeInsert: true };
  })()`;
}
