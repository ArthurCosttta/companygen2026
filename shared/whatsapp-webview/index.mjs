import { buildWebviewIdentityScript } from './identity.mjs';
import { buildWebviewAudioCaptureHookScript } from './audio-capture-hook.mjs';
import { buildWebviewPollScript } from './poll.mjs';
import { buildWebviewAudioExtractScript } from './audio-extract.mjs';
import { buildWebviewImageExtractScript } from './image-extract.mjs';
import { buildWebviewSendScript } from './send.mjs';
import { buildWebviewClickSendScript } from './click-send.mjs';
import { buildWebviewFocusComposerScript } from './focus-composer.mjs';
import { buildWebviewCheckMediaPreviewScript } from './check-media-preview.mjs';
import { buildWebviewClickMediaSendScript } from './click-media-send.mjs';
import { buildWebviewSettleMessageScript } from './settle-message.mjs';

export const WEBVIEW_SCRIPTS_VERSION = '2026.11.30-modular-audio1';
export { buildWebviewIdentityScript, buildWebviewAudioCaptureHookScript, buildWebviewPollScript, buildWebviewAudioExtractScript, buildWebviewImageExtractScript, buildWebviewSendScript, buildWebviewClickSendScript, buildWebviewFocusComposerScript, buildWebviewCheckMediaPreviewScript, buildWebviewClickMediaSendScript, buildWebviewSettleMessageScript };

export function getWebviewScriptsBundle() {
  return {
    version: WEBVIEW_SCRIPTS_VERSION,
    scripts: {
      identityScript: buildWebviewIdentityScript(),
      pollScript: buildWebviewPollScript(),
      focusComposerScript: buildWebviewFocusComposerScript(),
      checkMediaPreviewScript: buildWebviewCheckMediaPreviewScript(),
      clickMediaSendScript: buildWebviewClickMediaSendScript(),
    },
  };
}
