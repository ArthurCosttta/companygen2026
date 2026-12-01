export function buildWebviewCheckMediaPreviewScript() {
  return `(() => {
    const captionHost =
      document.querySelector('[data-testid="media-caption-input-container"]') ||
      document.querySelector('[data-testid="media-editor-drawer"]') ||
      document.querySelector('[data-animate-media-viewer]');
    const captionInput =
      captionHost?.querySelector('div[contenteditable="true"][data-lexical-editor="true"], [role="textbox"][contenteditable="true"], div[contenteditable="true"]') ||
      null;
    const allSendIcons = Array.from(
      document.querySelectorAll('[data-icon="wds-ic-send-filled"], [data-icon="send"], [data-testid="send"], button[aria-label*="Enviar" i], [role="button"][aria-label*="Enviar" i], button[aria-label*="Send" i], [role="button"][aria-label*="Send" i]'),
    );
    const modalSendBtn = allSendIcons
      .map((el) => el.closest('button, [role="button"]') || el)
      .find((btn) => {
        if (!btn) return false;
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return Boolean(captionHost) || !btn.closest('#main footer');
      });
    const isOpen = Boolean(captionHost || modalSendBtn);
    if (captionInput) {
      try {
        captionInput.click();
        captionInput.focus();
      } catch {}
    }
    return {
      isOpen,
      hasCaptionInput: Boolean(captionInput),
      hasSendButton: Boolean(modalSendBtn),
    };
  })()`;
}
