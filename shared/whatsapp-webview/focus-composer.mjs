export function buildWebviewFocusComposerScript() {
  return `(() => {
    const mainEl = document.querySelector('#main');
    const footer = mainEl?.querySelector('footer') || document;
    const composer =
      footer.querySelector('div[contenteditable="true"][data-lexical-editor="true"]') ||
      footer.querySelector('div[contenteditable="true"][data-tab="10"]') ||
      footer.querySelector('[role="textbox"][contenteditable="true"]') ||
      footer.querySelector('div[contenteditable="true"]');
    if (!composer) return { ok: false };
    composer.click();
    composer.focus();
    return { ok: true };
  })()`;
}
