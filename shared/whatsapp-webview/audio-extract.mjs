import { buildWebviewAudioCaptureHookScript } from './audio-capture-hook.mjs';

export function buildWebviewAudioExtractScript({ msgKey = '' } = {}) {
  const safeMsgKey = JSON.stringify(String(msgKey || ''));
  const hookExpr = buildWebviewAudioCaptureHookScript();
  return `(async () => {
    try { ${hookExpr}; } catch {}
    const targetMsgKey = ${safeMsgKey};
    const MAX_BYTES = 4 * 1024 * 1024;
    const mainEl = document.querySelector('#main');
    if (!mainEl) return { ok: false, reason: 'main_not_found' };

    const findBubble = () => {
      if (targetMsgKey) {
        const all = Array.from(mainEl.querySelectorAll('[data-testid="msg-container"], div[data-id], [data-testid^="conv-msg-"]'));
        const exact = all.find(
          (el) =>
            el.getAttribute('data-id') === targetMsgKey ||
            el.closest('[data-id]')?.getAttribute('data-id') === targetMsgKey ||
            el.getAttribute('data-testid') === targetMsgKey ||
            el.dataset?.cgMsgKey === targetMsgKey,
        );
        if (exact) return exact;
        return null;
      }
      const audioNodes = Array.from(
        mainEl.querySelectorAll('audio, [data-icon="audio-play"], [data-icon="ptt-play"], [data-icon*="play" i], [data-testid="audio-play"], [data-testid="ptt-play"], button[aria-label*="Ouvir" i], button[aria-label*="Reproduzir" i]'),
      );
      const lastNode = audioNodes[audioNodes.length - 1];
      return lastNode ? lastNode.closest('div[data-id], [data-testid^="conv-msg-"], .message-in, .message-out') || lastNode.parentElement : null;
    };

    const bubble = findBubble();
    if (!bubble) return { ok: false, reason: 'audio_bubble_not_found' };

    const getAudioSrc = (el) =>
      String(el?.currentSrc || el?.src || el?.querySelector?.('source')?.src || '').trim();

    const preexistingSrcs = new Set(
      [
        ...Array.from(document.querySelectorAll('audio')),
        ...(Array.isArray(window.__cgActiveAudioInstances) ? window.__cgActiveAudioInstances.map((x) => x?.audio).filter(Boolean) : []),
      ]
        .map((a) => getAudioSrc(a))
        .filter((s) => s.startsWith('blob:') || s.startsWith('https:')),
    );

    const getAudioEl = () => {
      const inside = bubble.querySelector('audio');
      if (inside && getAudioSrc(inside)) return inside;
      const domAudios = Array.from(document.querySelectorAll('audio'));
      const hookedAudios = Array.isArray(window.__cgActiveAudioInstances)
        ? window.__cgActiveAudioInstances.map((x) => x?.audio).filter(Boolean)
        : [];
      const allAudios = [...domAudios, ...hookedAudios].filter((a) => {
        const s = getAudioSrc(a);
        return s.startsWith('blob:') || s.startsWith('https:') || s.startsWith('data:audio/');
      });
      const fresh = allAudios.find((a) => !preexistingSrcs.has(getAudioSrc(a)));
      return fresh || null;
    };

    const muteAll = (muted) => {
      try {
        for (const a of Array.from(document.querySelectorAll('audio'))) {
          a.muted = muted;
          if (muted) a.volume = 0;
        }
        if (Array.isArray(window.__cgActiveAudioInstances)) {
          for (const entry of window.__cgActiveAudioInstances) {
            if (entry?.audio) {
              entry.audio.muted = muted;
              if (muted) entry.audio.volume = 0;
            }
          }
        }
      } catch {}
    };

    const clickStartedAt = Date.now();
    let audioEl = getAudioEl();
    let audioSrc = getAudioSrc(audioEl);
    let capturedHookEntry = null;
    let hookFailure = null;
    let clickedPlay = false;

    const findFreshHookedAudio = () => {
      const q = Array.isArray(window.__cgCapturedAudioQueue) ? window.__cgCapturedAudioQueue : [];
      for (let i = q.length - 1; i >= 0; i -= 1) {
        const entry = q[i];
        if (entry && entry.ts >= clickStartedAt - 1500 && entry.size >= 16) return entry;
      }
      return null;
    };

    if (!audioEl || !audioSrc) {
      muteAll(true);
      const playBtn =
        bubble.querySelector('[data-icon="audio-play"], [data-icon="ptt-play"], [data-icon*="play" i], [data-testid="audio-play"], [data-testid="ptt-play"]')?.closest('button, [role="button"]') ||
        bubble.querySelector('button[aria-label*="Ouvir" i], button[aria-label*="Reproduzir" i], button[aria-label*="Play" i]') ||
        bubble.querySelector('[data-icon="audio-play"], [data-icon="ptt-play"], [data-icon*="play" i]');
      if (playBtn) {
        try {
          playBtn.click();
          clickedPlay = true;
        } catch {}
      }
      const deadline = Date.now() + 6500;
      while (Date.now() < deadline) {
        muteAll(true);
        audioEl = getAudioEl();
        audioSrc = getAudioSrc(audioEl);
        if (audioEl && audioSrc && (audioSrc.startsWith('blob:') || audioSrc.startsWith('https:') || audioSrc.startsWith('data:audio/'))) {
          break;
        }
        capturedHookEntry = findFreshHookedAudio();
        if (capturedHookEntry) break;
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    if (audioEl) {
      try { audioEl.pause(); } catch {}
    }
    if (clickedPlay) {
      const pauseBtn =
        bubble.querySelector('[data-icon="audio-pause"], [data-icon="ptt-pause"], [data-testid="audio-pause"]')?.closest('button, [role="button"]') ||
        bubble.querySelector('button[aria-label*="Pausar" i], button[aria-label*="Pause" i]');
      if (pauseBtn) {
        try { pauseBtn.click(); } catch {}
      }
    }
    muteAll(true);

    const bytesToResult = (uint8, mimeType, durationSec = 0) => {
      if (!uint8 || uint8.length < 16) return { ok: false, reason: 'empty_audio_blob' };
      if (uint8.length > MAX_BYTES) return { ok: false, reason: 'audio_too_large', sizeBytes: uint8.length };
      const ascii = (start, end) => String.fromCharCode(...Array.from(uint8.subarray(start, end)));
      const isAudio = ascii(0, 4) === 'OggS' || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') ||
        ascii(0, 3) === 'ID3' || (uint8[0] === 0xff && (uint8[1] & 0xe0) === 0xe0) ||
        (uint8[0] === 0x1a && uint8[1] === 0x45 && uint8[2] === 0xdf && uint8[3] === 0xa3) ||
        ascii(4, 8) === 'ftyp';
      if (!isAudio) return { ok: false, reason: 'unsupported_audio_magic', headerHex: Array.from(uint8.subarray(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('') };
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < uint8.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, Array.from(uint8.subarray(i, i + chunkSize)));
      }
      return {
        ok: true,
        audioBase64: btoa(binary),
        mimeType: mimeType || 'audio/ogg',
        sizeBytes: uint8.length,
        durationSeconds: durationSec,
      };
    };

    if ((!audioEl || !audioSrc) && capturedHookEntry) {
      try {
        if (capturedHookEntry.kind === 'blob' && capturedHookEntry.blob) {
          const u8 = new Uint8Array(await capturedHookEntry.blob.arrayBuffer());
          const result = bytesToResult(u8, capturedHookEntry.mimeType || capturedHookEntry.blob.type || 'audio/ogg', 0);
          if (result.ok) return result;
          hookFailure = result;
        }
        if (capturedHookEntry.kind === 'arrayBuffer' && capturedHookEntry.buffer) {
          const result = bytesToResult(new Uint8Array(capturedHookEntry.buffer), capturedHookEntry.mimeType || 'audio/ogg', 0);
          if (result.ok) return result;
          hookFailure = result;
        }
      } catch {}
    }

    if (!audioEl || !audioSrc) {
      return hookFailure || { ok: false, reason: 'audio_src_unavailable' };
    }

    try {
      const res = await fetch(audioSrc);
      if (!res.ok) return { ok: false, reason: 'audio_fetch_failed' };
      const blob = await res.blob();
      if (!blob || blob.size < 16) return { ok: false, reason: 'empty_audio_blob' };
      const buf = new Uint8Array(await blob.arrayBuffer());
      const durationSeconds = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? Math.round(audioEl.duration) : 0;
      return bytesToResult(buf, blob.type || 'audio/ogg', durationSeconds);
    } catch (err) {
      return { ok: false, reason: err?.message || 'audio_extract_error' };
    }
  })()`;
}
