export function buildWebviewClickMediaSendScript() {
  return `(() => {
    const captionHost =
      document.querySelector('[data-testid="media-caption-input-container"]')?.closest('[role="dialog"], div') ||
      document.querySelector('[data-testid="media-editor-drawer"]') ||
      document.querySelector('[data-animate-media-viewer]');
    const allSendCandidates = Array.from(
      document.querySelectorAll('[data-icon="wds-ic-send-filled"], [data-icon="send"], [data-testid="send"], button[aria-label*="Enviar" i], [role="button"][aria-label*="Enviar" i], button[aria-label*="Send" i], [role="button"][aria-label*="Send" i]'),
    );
    const modalBtn = allSendCandidates
      .map((el) => el.closest('button, [role="button"]') || el)
      .find((btn) => {
        if (!btn) return false;
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return (captionHost && captionHost.contains(btn)) || !btn.closest('#main footer');
      }) || allSendCandidates.map((el) => el.closest('button, [role="button"]') || el).pop();

    if (modalBtn) {
      modalBtn.click();
      return { ok: true, method: 'media_send_button' };
    }
    return { ok: false, error: 'Botão enviar da prévia de mídia não encontrado' };
  })()`;
}
