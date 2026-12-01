export function buildWebviewIdentityScript() {
  return `(() => {
    const preferredKeys = ['last-wid-md', 'last-wid', 'last-wid-deprecated'];
    const values = preferredKeys.map((key) => {
      try { return localStorage.getItem(key); } catch { return null; }
    }).filter(Boolean);

    let phoneE164 = '';
    for (const value of values) {
      const text = String(value);
      const jid = text.match(/(\\d{10,15})(?::\\d+)?@(?:c\\.us|s\\.whatsapp\\.net)/i);
      if (jid) {
        phoneE164 = jid[1];
        break;
      }
      try {
        const parsed = JSON.parse(text);
        const serialized = String(parsed?.wid?._serialized || parsed?.wid || parsed?.serialized || parsed?.user || '');
        const parsedJid = serialized.match(/(\\d{10,15})(?::\\d+)?@(?:c\\.us|s\\.whatsapp\\.net)/i);
        if (parsedJid) {
          phoneE164 = parsedJid[1];
          break;
        }
      } catch {}
    }

    const extractDigitsOnly = (v) => String(v || '').replace(/\\D/g, '');
    if (!phoneE164) {
      try {
        const widUser = window?.Store?.Conn?.wid?.user || window?.Store?.User?.getMaybeMePnUser?.()?.user || '';
        const digits = extractDigitsOnly(widUser);
        if (digits.length >= 10 && digits.length <= 15) phoneE164 = digits;
      } catch {}
    }

    const hasPaneSide = Boolean(document.querySelector('#pane-side'));
    const hasQr = Boolean(
      document.querySelector('canvas[aria-label*="Scan" i], [data-testid="qrcode"] canvas, [data-ref] canvas'),
    );
    const loggedIn = hasPaneSide && !hasQr;
    const connected = Boolean(loggedIn);

    return {
      connected,
      loggedIn,
      phoneE164,
      source: 'webview-storage',
    };
  })()`;
}
