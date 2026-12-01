import { buildWebviewAudioCaptureHookScript } from './audio-capture-hook.mjs';

export function buildWebviewPollScript() {
  const hookExpr = buildWebviewAudioCaptureHookScript();
  return `(() => {
    try { ${hookExpr}; } catch {}
    const normalizeText = (raw) =>
      String(raw || '')
        .normalize('NFKD')
        .replace(/[\\u0300-\\u036f]/g, '')
        .replace(/[\\u200e\\u200f\\u202a-\\u202e]/g, '')
        .replace(/[*_~\\x60"'.,!?;:()\\[\\]{}]/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim()
        .toLowerCase();

    const extractDigits = (raw) => String(raw || '').replace(/\\D/g, '');

    const hashTextSimple = (raw) => {
      const s = normalizeText(raw);
      let h = 2166136261;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = (h * 16777619) >>> 0;
      }
      return s ? (h.toString(16) + ':' + s.length) : '';
    };

    const getState = () => {
      if (!window.__cgWaResponderState) {
        window.__cgWaResponderState = {
          baselineDone: false,
          bootAt: Date.now(),
          seenSignatures: {},
          processedMsgIds: {},
          pendingMsgIds: {},
          recoverMsgIds: {},
          botSentTexts: [],
          sentSofiaHashes: [],
          lastMainChatKey: '',
          pendingOpenedTitle: '',
          pendingOpenedAt: 0,
          pendingUnreadCount: 0,
        };
      }
      const st = window.__cgWaResponderState;
      if (!st.pendingMsgIds) st.pendingMsgIds = {};
      if (!st.recoverMsgIds) st.recoverMsgIds = {};
      if (!Number.isFinite(st.bootAt)) st.bootAt = Date.now();
      const cutoff = Date.now() - 10 * 60 * 1000;
      st.botSentTexts = (st.botSentTexts || []).filter((entry) => entry && entry.ts >= cutoff);
      st.sentSofiaHashes = (Array.isArray(st.sentSofiaHashes) ? st.sentSofiaHashes : []).slice(-50);
      return st;
    };

    const st = getState();

    const preferredKeys = ['last-wid-md', 'last-wid', 'last-wid-deprecated'];
    let selfPhone = '';
    for (const key of preferredKeys) {
      let val = null;
      try { val = localStorage.getItem(key); } catch {}
      if (!val) continue;
      const m = String(val).match(/(\\d{10,15})(?::\\d+)?@(?:c\\.us|s\\.whatsapp\\.net)/i);
      if (m) { selfPhone = m[1]; break; }
    }
    if (!selfPhone) {
      try {
        const widUser = window?.Store?.Conn?.wid?.user || window?.Store?.User?.getMaybeMePnUser?.()?.user || '';
        const d = extractDigits(widUser);
        if (d.length >= 10 && d.length <= 15) selfPhone = d;
      } catch {}
    }

    const queryFirst = (root, candidates) => {
      if (!root) return null;
      for (const sel of candidates) {
        try {
          const el = root.querySelector(sel);
          if (el) return el;
        } catch {}
      }
      return null;
    };

    const paneSide = queryFirst(document, ['#pane-side', '[data-testid="chat-list"]', '[aria-label*="Lista de conversas" i]']);
    const hasQr = Boolean(
      document.querySelector('canvas[aria-label*="Scan" i], [data-testid="qrcode"] canvas, [data-ref] canvas'),
    );
    if (!paneSide || hasQr) {
      st.baselineDone = false;
      st.lastMainChatKey = '';
      st.degradedPollCount = 0;
      return {
        loggedIn: false,
        connected: false,
        phoneE164: selfPhone,
        action: 'waiting_login',
        selectorHealth: 'ok',
      };
    }

    const isBotSentMatch = (text) => {
      const norm = normalizeText(text);
      if (!norm) return false;
      const canonical = (raw) => normalizeText(String(raw || '').replace(/(^|\\n)\\s*(?:\\d+[.)]|[•*-])\\s*/g, '$1'));
      const canonicalText = canonical(text);
      const h = hashTextSimple(text);
      const nowTs = Date.now();
      const inHashQueue = (st.sentSofiaHashes || []).some(
        (entry) => entry && entry.hash === h && nowTs - Number(entry.ts || 0) <= 10 * 60 * 1000,
      );
      if (inHashQueue) return true;
      return (st.botSentTexts || []).some((entry) => {
        if (!entry || nowTs - Number(entry.ts || 0) > 10 * 60 * 1000) return false;
        if (entry.norm === norm) return true;
        if (entry.raw && canonical(entry.raw) === canonicalText) return true;
        if (norm.length >= 14 && entry.norm.includes(norm)) return true;
        if (entry.norm.length >= 14 && norm.includes(entry.norm)) return true;
        const headA = norm.slice(0, 32);
        const headB = String(entry.norm || '').slice(0, 32);
        return headA.length >= 18 && headA === headB;
      });
    };

    const extractRowTitle = (row) => {
      const explicit =
        row.querySelector('[data-testid="cell-frame-title"] span[title]') ||
        row.querySelector('[data-testid="cell-frame-title"] span[dir="auto"]') ||
        row.querySelector('[data-testid="cell-frame-title"]') ||
        row.querySelector('span[title][dir="auto"]') ||
        row.querySelector('span[title]');
      return String(explicit?.getAttribute('title') || explicit?.textContent || '').trim();
    };

    const parseRowInfo = (row) => {
      const title = extractRowTitle(row);
      const unreadEl = row.querySelector(
        '[data-testid="icon-unread-count"], [aria-label*="não lida" i], [aria-label*="nao lida" i], [aria-label*="unread" i]',
      );
      let unreadCount = 0;
      if (unreadEl) {
        const fromText = parseInt(String(unreadEl.textContent || '').replace(/\\D/g, ''), 10);
        const fromAria = parseInt(String(unreadEl.getAttribute('aria-label') || '').replace(/\\D/g, ''), 10);
        unreadCount = Number.isFinite(fromText) && fromText > 0
          ? fromText
          : Number.isFinite(fromAria) && fromAria > 0
            ? fromAria
            : 1;
      }
      const rowText = String(row.innerText || row.textContent || '').replace(/\\s+/g, ' ').trim();
      const signature = normalizeText(title) + '|' + unreadCount + '|' + normalizeText(rowText);
      return { title, unreadCount, signature };
    };

    const getSidebarRows = () => {
      const candidates = Array.from(paneSide.querySelectorAll('[role="row"], [role="listitem"]'));
      if (candidates.length > 0) return candidates;
      return Array.from(paneSide.querySelectorAll('[data-testid="cell-frame-container"]'));
    };

    const clickSidebarRow = (row) => {
      const clickable =
        row.querySelector('[data-testid="cell-frame-container"]') ||
        row.querySelector('[tabindex="-1"]') ||
        row.querySelector('[role="gridcell"]') ||
        row;
      try { clickable.scrollIntoView({ block: 'nearest' }); } catch {}
      const evtInit = { bubbles: true, cancelable: true, view: window };
      clickable.dispatchEvent(new MouseEvent('mousedown', evtInit));
      clickable.dispatchEvent(new MouseEvent('mouseup', evtInit));
      clickable.dispatchEvent(new MouseEvent('click', evtInit));
    };

    const shouldSkipChatTitle = (title) => {
      const norm = normalizeText(title);
      if (!norm) return true;
      if (norm === 'whatsapp' || norm === 'whatsapp business') return true;
      if (norm === 'arquivadas' || norm === 'archived') return true;
      return false;
    };

    const getMainHeaderTitle = (mainEl) => {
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
      const infoHeader = header.querySelector('[data-testid="conversation-info-header"]');
      if (infoHeader) {
        const infoSpan =
          infoHeader.querySelector('span[dir="auto"]:not([data-testid="selectable-text"])') ||
          infoHeader.querySelector('span[title]:not([data-testid="selectable-text"])');
        const txt = String(infoSpan?.getAttribute('title') || infoSpan?.textContent || '').trim();
        if (txt) return txt;
      }
      const span =
        header.querySelector('span[dir="auto"][title]') ||
        header.querySelector('span[dir="auto"]:not([data-testid="selectable-text"])') ||
        header.querySelector('span[title]');
      return String(span?.getAttribute('title') || span?.textContent || '').trim();
    };

    const isGroupOrChannelMain = (mainEl, sampleDataId) => {
      if (/@g\\.us|@newsletter|status@broadcast/i.test(sampleDataId || '')) return true;
      if (mainEl.querySelector('[data-id*="@g.us"], [data-id*="@newsletter"]')) return true;
      const header = mainEl.querySelector('header');
      if (!header) return false;
      if (header.querySelector('[data-icon="default-group"], [data-icon="newsletter-outline"]')) return true;
      const subtitleText = normalizeText(
        header.querySelector('[data-testid="selectable-text"]')?.textContent || '',
      );
      if (/dados do grupo|group info/.test(subtitleText)) return true;
      return false;
    };

    const collectMainMessages = (mainEl) => {
      const bubbles = Array.from(mainEl.querySelectorAll('[data-testid="msg-container"]'));
      if (bubbles.length > 0) {
        return bubbles.filter((el) => !el.querySelector('[data-testid="msg-container"]'));
      }
      let candidates = Array.from(mainEl.querySelectorAll('[data-testid^="conv-msg-"]'));
      if (candidates.length === 0) {
        candidates = Array.from(mainEl.querySelectorAll('div[data-id]'));
      }
      if (candidates.length > 0) {
        return candidates.filter(
          (el) =>
            (!el.parentElement || !el.parentElement.closest('[data-testid^="conv-msg-"], div[data-id]')) &&
            el.querySelectorAll('[data-pre-plain-text]').length <= 1,
        );
      }
      return Array.from(mainEl.querySelectorAll('.message-in, .message-out'));
    };

    const detectAudioBubble = (msgEl) => {
      const audioEl = msgEl.querySelector('audio');
      const playMarker = msgEl.querySelector(
        '[data-icon="audio-play"], [data-icon="ptt-play"], [data-testid="audio-play"], [aria-label*="Mensagem de voz" i], [aria-label*="Voice message" i], [aria-label*="Reproduzir mensagem de voz" i]',
      );
      const isAudio = Boolean(audioEl || playMarker);
      if (!isAudio) return { isAudio: false, durationHint: '', durationSeconds: 0 };
      let durationHint = '';
      let durationSeconds = 0;
      if (audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        durationSeconds = Math.round(audioEl.duration);
        durationHint = '0:' + String(durationSeconds).padStart(2, '0');
      } else {
        const playerText = String(playMarker?.closest('[data-testid*="audio"], [role="button"]')?.parentElement?.innerText || '');
        const durMatch = playerText.match(/\\b(\\d{1,2}):(\\d{2})\\b/);
        if (durMatch) {
          const parsedSeconds = parseInt(durMatch[1], 10) * 60 + parseInt(durMatch[2], 10);
          if (parsedSeconds <= 60) {
            durationSeconds = parsedSeconds;
            durationHint = durMatch[0];
          }
        }
      }
      return { isAudio: true, durationHint, durationSeconds };
    };

    const detectImageBubble = (msgEl) => {
      // Voice notes contain a large contact portrait. It is never the customer's photo.
      if (detectAudioBubble(msgEl).isAudio) return { isImage: false, imgSrc: '', width: 0, height: 0 };
      const imgs = Array.from(msgEl.querySelectorAll('img'));
      for (const img of imgs) {
        const src = String(img.currentSrc || img.getAttribute('src') || img.src || '').trim();
        const isMediaUrl =
          src.startsWith('blob:') ||
          src.startsWith('data:image/') ||
          /^https:\\/\\/[^/]*whatsapp\\.net\\//i.test(src);
        if (!src || !isMediaUrl) continue;
        if (img.classList.contains('emoji') || img.hasAttribute('data-plain-text') || /^(?:figurinha|sticker)/i.test(img.alt || '')) continue;
        if (img.closest('[data-testid="quoted-message"], [data-testid="avatar"], [data-testid="author"], header')) {
          continue;
        }
        const natW = Number(img.naturalWidth || 0);
        const natH = Number(img.naturalHeight || 0);
        const rect = img.getBoundingClientRect();
        const parentRect = img.parentElement ? img.parentElement.getBoundingClientRect() : { width: 0, height: 0 };
        const dispW = Math.max(Number(rect.width || 0), Number(img.width || 0), Number(parentRect.width || 0));
        const dispH = Math.max(Number(rect.height || 0), Number(img.height || 0), Number(parentRect.height || 0));
        if (natW > 0 && natW < 48) continue;
        if (natH > 0 && natH < 48) continue;
        const maxW = Math.max(natW, dispW);
        const maxH = Math.max(natH, dispH);
        if (maxW < 48 || maxH < 48) continue;
        return { isImage: true, imgSrc: src, width: maxW, height: maxH };
      }
      const mediaCanvas = Array.from(
        msgEl.querySelectorAll('[data-testid="media-url-provider"] canvas, [data-testid="image-thumb"] canvas, canvas'),
      ).find((c) => {
        if (c.closest('[data-testid="quoted-message"], [data-testid="avatar"], header')) return false;
        const r = c.getBoundingClientRect();
        return Math.max(c.width || 0, r.width || 0) >= 64 && Math.max(c.height || 0, r.height || 0) >= 64;
      });
      if (mediaCanvas) {
        return {
          isImage: true,
          imgSrc: 'canvas',
          width: mediaCanvas.width || 120,
          height: mediaCanvas.height || 120,
        };
      }
      return { isImage: false, imgSrc: '', width: 0, height: 0 };
    };

    const detectOtherMediaBubble = (msgEl, audio, image) => {
      if (audio.isAudio || image.isImage) return '';
      if (msgEl.querySelector('video, [data-testid*="video"], [data-icon*="video"]')) return 'video';
      if (msgEl.querySelector('[data-testid*="document"], [data-icon*="document"], a[download]')) return 'document';
      if (msgEl.querySelector('img[alt*="sticker" i], img[alt*="figurinha" i], [data-testid*="sticker"]')) return 'sticker';
      return '';
    };

    const extractMessageText = (msgEl) => {
      const textEls = Array.from(
        msgEl.querySelectorAll('span.selectable-text, [data-testid="selectable-text"]'),
      );
      if (textEls.length > 0) {
        const parts = [];
        for (const el of textEls) {
          if (el.parentElement && el.parentElement.closest('span.selectable-text, [data-testid="selectable-text"]')) {
            continue;
          }
          if (el.closest('[data-testid="quoted-message"], [data-testid="quoted-msg"]')) continue;
          const t = String(el.innerText || el.textContent || '').trim();
          if (t) parts.push(t);
        }
        const joined = parts.join('\\n').trim();
        if (joined) return joined;
      }
      const copyable = msgEl.querySelector('[data-pre-plain-text]');
      if (copyable) {
        return String(copyable.innerText || copyable.textContent || '').trim();
      }
      return '';
    };

    const buildMsgKey = (msgEl, chatTitle, idx, textOrTag) => {
      const carrier = msgEl.closest('[data-id]');
      const dataId = msgEl.getAttribute('data-id') ||
        (carrier?.querySelectorAll('[data-testid="msg-container"]').length === 1 ? carrier.getAttribute('data-id') : '');
      if (dataId) return dataId;
      const testId = msgEl.getAttribute('data-testid');
      if (testId && testId.startsWith('conv-msg-')) return testId;
      if (msgEl.dataset && msgEl.dataset.cgMsgKey) return msgEl.dataset.cgMsgKey;
      const pre = msgEl.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '';
      const stableTag = String(textOrTag || '').startsWith('audio:') ? 'audio' : String(textOrTag || '').slice(0, 80);
      const generated = chatTitle + '|' + pre + '|' + stableTag;
      if (msgEl.dataset) msgEl.dataset.cgMsgKey = generated;
      return generated;
    };

    const messageMinute = (prePlain) => {
      const match = String(prePlain || '').match(/^\\[(\\d{1,2}):(\\d{2}),\\s*(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})\\]/);
      if (!match) return 0;
      const time = new Date(Number(match[5]), Number(match[4]) - 1, Number(match[3]), Number(match[1]), Number(match[2])).getTime();
      return Number.isFinite(time) ? time : 0;
    };

    const classifyDirection = (msgEl, mainEl, chatTitle, isSelfChat, prePlain) => {
      const carrier = msgEl.closest('[data-id]');
      const dataId = msgEl.getAttribute('data-id') ||
        (carrier?.querySelectorAll('[data-testid="msg-container"]').length === 1 ? carrier.getAttribute('data-id') : '') || '';
      const hasOutClass =
        msgEl.classList.contains('message-out') ||
        Boolean(msgEl.closest('.message-out')) ||
        Boolean(msgEl.querySelector('.message-out'));
      const hasInClass =
        msgEl.classList.contains('message-in') ||
        Boolean(msgEl.closest('.message-in')) ||
        Boolean(msgEl.querySelector('.message-in'));

      if (/^false_/.test(dataId) || hasInClass) return { isIncoming: true, isOutgoing: false };
      if (/^true_/.test(dataId) || hasOutClass) return { isIncoming: false, isOutgoing: true };

      if (msgEl.querySelector('[data-testid="tail-in"], [data-icon="tail-in"]')) {
        return { isIncoming: true, isOutgoing: false };
      }
      if (
        msgEl.querySelector(
          '[data-testid="tail-out"], [data-icon="tail-out"], [data-icon="msg-check"], [data-icon="msg-dblcheck"], [data-icon="msg-time"], [data-testid="msg-check"], [data-testid="msg-dblcheck"], [data-testid="msg-time"], [data-testid="msg-dblcheck-ack"]',
        )
      ) {
        return { isIncoming: false, isOutgoing: true };
      }

      if (isSelfChat) return { isIncoming: false, isOutgoing: true };

      const bubble = msgEl.querySelector('[data-testid="msg-container"]') || msgEl;
      try {
        const mainRect = mainEl.getBoundingClientRect();
        const msgRect = bubble.getBoundingClientRect();
        if (mainRect.width > 200 && msgRect.width > 0 && msgRect.width < mainRect.width * 0.85) {
          const leftOffset = msgRect.left - mainRect.left;
          const rightOffset = mainRect.right - msgRect.right;
          if (leftOffset < mainRect.width * 0.16 && rightOffset > mainRect.width * 0.08) {
            return { isIncoming: true, isOutgoing: false };
          }
          if (rightOffset < mainRect.width * 0.12 && leftOffset > mainRect.width * 0.18) {
            return { isIncoming: false, isOutgoing: true };
          }
        }
      } catch {}

      const authorMatch = String(prePlain || '').match(/^\\[[^\\]]+\\]\\s*(.+?):\\s*$/);
      if (authorMatch && chatTitle) {
        const authorNorm = normalizeText(authorMatch[1]);
        const titleNorm = normalizeText(chatTitle);
        if (authorNorm && titleNorm && authorNorm === titleNorm) {
          return { isIncoming: true, isOutgoing: false };
        }
      }

      return { isIncoming: false, isOutgoing: false };
    };

    const seedMainMessages = (mainEl, chatTitle) => {
      const msgs = collectMainMessages(mainEl);
      for (let i = 0; i < msgs.length; i += 1) {
        const m = msgs[i];
        const txt = extractMessageText(m);
        const audio = detectAudioBubble(m);
        const img = detectImageBubble(m);
        const key = buildMsgKey(
          m,
          chatTitle,
          i,
          txt || (audio.isAudio ? 'audio:' + audio.durationHint : img.isImage ? 'image' : ''),
        );
        if (key && !st.recoverMsgIds[key]) st.processedMsgIds[key] = Date.now();
      }
      return msgs;
    };

    const rows = getSidebarRows();

    // 1) Baseline inicial: evita responder backlog antigo de dias/semanas anteriores
    if (!st.baselineDone) {
      if (rows.length === 0 || !rows.some((row) => parseRowInfo(row).title)) {
        return { loggedIn: true, connected: true, phoneE164: selfPhone, action: 'waiting_sidebar' };
      }
      for (const row of rows) {
        const info = parseRowInfo(row);
        if (info.signature) st.seenSignatures[info.signature] = true;
      }
      const mainInit = document.querySelector('#main');
      if (mainInit) {
        const initTitle = getMainHeaderTitle(mainInit);
        st.lastMainChatKey = normalizeText(initTitle);
        seedMainMessages(mainInit, initTitle);
      }
      st.baselineDone = true;
      return {
        loggedIn: true,
        connected: true,
        phoneE164: selfPhone,
        action: 'baseline',
      };
    }

    // 2) Verifica o chat aberto em #main com coleta completa de rajada (até 12 balões) + áudio
    const mainEl = document.querySelector('#main');
    if (mainEl) {
      const chatTitle = getMainHeaderTitle(mainEl);
      const chatKey = normalizeText(chatTitle);
      const msgs = collectMainMessages(mainEl);
      if (msgs.length > 0 && chatTitle && !shouldSkipChatTitle(chatTitle)) {
        const lastEl = msgs[msgs.length - 1];
        const lastDataId = lastEl.getAttribute('data-id') || '';

        if (!isGroupOrChannelMain(mainEl, lastDataId)) {
          const jidMatch = lastDataId.match(/(?:false|true)_(\\d{10,15})@(?:c\\.us|s\\.whatsapp\\.net)/i);
          const chatPhone = jidMatch ? jidMatch[1] : extractDigits(chatTitle).length >= 10 ? extractDigits(chatTitle) : '';
          const isSelfChat =
            Boolean(selfPhone && chatPhone && chatPhone === selfPhone) ||
            /^(?:meu n[uú]mero|you|voc[eê])\\b|\\(voc[eê]\\)|\\(you\\)/i.test(chatKey);

          const switchedChats = chatKey !== st.lastMainChatKey;
          const wasPendingUnreadSwitch =
            Boolean(st.pendingOpenedTitle) &&
            normalizeText(st.pendingOpenedTitle) === chatKey &&
            Date.now() - st.pendingOpenedAt < 10_000;
          const unreadCap = wasPendingUnreadSwitch && Number(st.pendingUnreadCount) > 0
            ? Math.min(12, Math.max(1, Number(st.pendingUnreadCount)))
            : 12;

          if (switchedChats) {
            st.lastMainChatKey = chatKey;
            if (!wasPendingUnreadSwitch) {
              // Conversa aberta manualmente: o histórico visível vira baseline.
              // Mensagens antigas não podem ser confundidas com uma nova rajada.
              const allMsgs = collectMainMessages(mainEl);
              for (let si = 0; si < allMsgs.length; si += 1) {
                const m = allMsgs[si];
                const txt = extractMessageText(m);
                const audio = detectAudioBubble(m);
                const img = detectImageBubble(m);
                const key = buildMsgKey(
                  m,
                  chatTitle,
                  si,
                  txt || (audio.isAudio ? 'audio:' + audio.durationHint : img.isImage ? 'image' : ''),
                );
                if (key && !st.recoverMsgIds[key]) st.processedMsgIds[key] = Date.now();
              }
              st.pendingOpenedTitle = '';
              st.pendingUnreadCount = 0;
            }
          }

          if (wasPendingUnreadSwitch) {
            st.pendingOpenedTitle = '';
            st.pendingUnreadCount = 0;
          }

          // Verifica primeiro Human Takeover na última mensagem
          const lastPrePlain = lastEl.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '';
          const lastDir = classifyDirection(lastEl, mainEl, chatTitle, isSelfChat, lastPrePlain);
          const lastTxt = extractMessageText(lastEl);
          const lastAudio = detectAudioBubble(lastEl);
          const lastImage = detectImageBubble(lastEl);
          const lastKey = buildMsgKey(
            lastEl,
            chatTitle,
            msgs.length - 1,
            lastTxt || (lastAudio.isAudio ? 'audio:' + lastAudio.durationHint : lastImage.isImage ? 'image' : ''),
          );

          if (lastDir.isOutgoing && !isSelfChat && lastTxt && !st.processedMsgIds[lastKey] && !isBotSentMatch(lastTxt)) {
            st.processedMsgIds[lastKey] = Date.now();
            const customerKey = chatPhone || chatKey;
            return {
              loggedIn: true,
              connected: true,
              phoneE164: selfPhone,
              action: 'manual_human_takeover',
              customerKey,
              customerName: chatTitle,
              chatTitle,
              chatPhone: chatPhone || '',
              msgKey: lastKey,
              snippet: lastTxt.slice(0, 140),
              ts: Date.now(),
            };
          }

          // Caminha de trás para frente coletando TODOS os balões novos consecutivos da rajada (texto + áudio + imagem)
          const batchReversed = [];
          const lowerBound = Math.max(0, msgs.length - 25);
          for (let i = msgs.length - 1; i >= lowerBound; i -= 1) {
            const el = msgs[i];
            const prePlain = el.querySelector('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '';
            const txt = extractMessageText(el);
            const audio = detectAudioBubble(el);
            const image = detectImageBubble(el);
            const otherMedia = detectOtherMediaBubble(el, audio, image);
            const itemKey = buildMsgKey(
              el,
              chatTitle,
              i,
              txt || (audio.isAudio ? 'audio:' + audio.durationHint : image.isImage ? 'image' : ''),
            );

            const sentMinute = messageMinute(prePlain);
            if (!st.recoverMsgIds[itemKey] && sentMinute && sentMinute < Math.floor(st.bootAt / 60_000) * 60_000) {
              st.processedMsgIds[itemKey] = Date.now();
              break;
            }

            if (st.processedMsgIds[itemKey]) {
              break;
            }
            if (st.pendingMsgIds[itemKey]) {
              if (Date.now() - st.pendingMsgIds[itemKey] < 180_000) break;
              delete st.pendingMsgIds[itemKey];
            }

            const dir = classifyDirection(el, mainEl, chatTitle, isSelfChat, prePlain);
            if (dir.isOutgoing && !isSelfChat) {
              // Chegamos na última resposta da loja/Sofia: encerra a rajada do cliente
              break;
            }
            if (txt && isBotSentMatch(txt)) {
              st.processedMsgIds[itemKey] = Date.now();
              break;
            }

            const eligibleIncoming = (dir.isIncoming || isSelfChat) && (!dir.isOutgoing || isSelfChat);
            if (!eligibleIncoming) continue;

            if (audio.isAudio || image.isImage || otherMedia || txt) {
              const kind = otherMedia
                ? otherMedia
                : audio.isAudio && !txt
                  ? 'audio'
                  : image.isImage && txt
                  ? 'text_image'
                  : image.isImage
                    ? 'image'
                    : 'text';
              batchReversed.push({
                kind,
                hasAudio: audio.isAudio,
                hasImage: image.isImage,
                imgMsgKey: image.isImage ? itemKey : '',
                durationHint: audio.durationHint,
                durationSeconds: audio.durationSeconds,
                text: otherMedia ? '[' + otherMedia + ' do cliente]' : txt,
                msgKey: itemKey,
                prePlain,
              });
            }

            if (batchReversed.length >= unreadCap) {
              break;
            }
          }

          if (batchReversed.length > 0) {
            const batch = batchReversed.reverse();
            const nowTs = Date.now();
            const freshItems = [];
            for (const item of batch) {
              st.pendingMsgIds[item.msgKey] = nowTs;
              delete st.recoverMsgIds[item.msgKey];
              freshItems.push(item);
            }

            if (freshItems.length > 0) {
              for (const row of rows) {
                const info = parseRowInfo(row);
                if (info.title && normalizeText(info.title) === chatKey && info.signature) {
                  st.seenSignatures[info.signature] = true;
                }
              }
              const mergedText = freshItems.map((it) => it.text).filter(Boolean).join('\\n');
              const tailItem = freshItems[freshItems.length - 1];
              const firstImageItem = freshItems.find((it) => it.hasImage && it.imgMsgKey);
              return {
                loggedIn: true,
                connected: true,
                phoneE164: selfPhone,
                action: 'incoming',
                chatTitle,
                chatPhone: chatPhone || (isSelfChat ? selfPhone : '') || '',
                isSelfChat,
                msgKey: tailItem.msgKey,
                msgKeys: freshItems.map((item) => item.msgKey),
                prePlain: tailItem.prePlain || '',
                text: mergedText,
                items: freshItems,
                hasAudio: freshItems.some((it) => it.kind === 'audio' || it.hasAudio),
                hasImage: freshItems.some((it) => it.kind === 'image' || it.kind === 'text_image' || it.hasImage),
                imgMsgKey: firstImageItem ? firstImageItem.imgMsgKey : '',
              };
            }
          }
        }
      }
    }

    // 3) Procura conversas não lidas na barra lateral que mudaram após o baseline
    for (const row of rows) {
      const info = parseRowInfo(row);
      if (!info.title || info.unreadCount <= 0 || shouldSkipChatTitle(info.title)) continue;
      if (st.seenSignatures[info.signature]) continue;

      st.seenSignatures[info.signature] = true;
      st.pendingOpenedTitle = info.title;
      st.pendingOpenedAt = Date.now();
      st.pendingUnreadCount = info.unreadCount;
      clickSidebarRow(row);
      return {
        loggedIn: true,
        connected: true,
        phoneE164: selfPhone,
        action: 'opened_unread_chat',
        chatTitle: info.title,
        unreadCount: info.unreadCount,
      };
    }

    const composerProbe = document.querySelector('#main [contenteditable="true"], #main footer div[role="textbox"]');
    const isMissingSidebar = rows.length === 0;
    const isMissingComposer = Boolean(document.querySelector('#main') && !composerProbe);
    if (isMissingSidebar || isMissingComposer) {
      st.degradedPollCount = Number(st.degradedPollCount || 0) + 1;
    } else {
      st.degradedPollCount = 0;
    }
    const selectorHealth = st.degradedPollCount >= 3 ? 'degraded' : 'ok';
    const missingSelector =
      selectorHealth === 'degraded'
        ? isMissingSidebar
          ? 'sidebar_rows'
          : 'main_composer'
        : '';

    return {
      loggedIn: true,
      connected: true,
      phoneE164: selfPhone,
      action: 'idle',
      selectorHealth,
      ...(missingSelector ? { missingSelector } : {}),
    };
  })()`;
}
