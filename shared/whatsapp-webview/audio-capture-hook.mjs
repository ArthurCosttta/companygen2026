export function buildWebviewAudioCaptureHookScript() {
  return `(() => {
    if (window.__cgAudioHookInstalled) return { ok: true, already: true };
    window.__cgAudioHookInstalled = true;
    window.__cgCapturedAudioQueue = window.__cgCapturedAudioQueue || [];
    window.__cgActiveAudioInstances = window.__cgActiveAudioInstances || [];

    const pushAudioEntry = (entry) => {
      try {
        const q = window.__cgCapturedAudioQueue;
        q.push({ ...entry, ts: Date.now() });
        if (q.length > 24) q.splice(0, q.length - 24);
      } catch {}
    };

    try {
      const origCreateObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = function (obj) {
        const resultUrl = origCreateObjectURL(obj);
        try {
          if (obj && typeof obj.size === 'number' && obj.size > 16 && obj.size <= 5 * 1024 * 1024) {
            const type = String(obj.type || '').toLowerCase();
            if (!type || type.startsWith('audio/') || type.includes('ogg') || type.includes('opus') || type.includes('webm')) {
              pushAudioEntry({ kind: 'blob', blob: obj, url: resultUrl, mimeType: type || 'audio/ogg', size: obj.size });
            }
          }
        } catch {}
        return resultUrl;
      };
    } catch {}

    try {
      const OrigAudio = window.Audio;
      if (typeof OrigAudio === 'function') {
        window.Audio = function (...args) {
          const inst = new OrigAudio(...args);
          try {
            inst.muted = true;
            inst.volume = 0;
            const list = window.__cgActiveAudioInstances;
            list.push({ audio: inst, ts: Date.now() });
            if (list.length > 24) list.splice(0, list.length - 24);
          } catch {}
          return inst;
        };
        window.Audio.prototype = OrigAudio.prototype;
      }
    } catch {}

    try {
      const CtxProto = (window.BaseAudioContext || window.AudioContext)?.prototype;
      if (CtxProto && typeof CtxProto.decodeAudioData === 'function') {
        const origDecode = CtxProto.decodeAudioData;
        CtxProto.decodeAudioData = function (audioData, ...rest) {
          try {
            if (audioData && audioData.byteLength > 16 && audioData.byteLength <= 5 * 1024 * 1024) {
              const cloneBuf = audioData.slice(0);
              pushAudioEntry({ kind: 'arrayBuffer', buffer: cloneBuf, mimeType: 'audio/ogg', size: cloneBuf.byteLength });
            }
          } catch {}
          return origDecode.call(this, audioData, ...rest);
        };
      }
    } catch {}
    return { ok: true, installed: true };
  })()`;
}
