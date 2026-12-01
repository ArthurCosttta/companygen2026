import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { LOCAL_WHISPER_SCRIPT } from './config.mjs';
import { ensureLocalWhisperServer } from './ensure-local-whisper.mjs';
import { runPythonWhisperOnce } from './run-python-whisper.mjs';

export async function transcribeWithLocalPython({ buf, ext, mimeType, timeoutMs, fetchImpl }) {
  if (!existsSync(LOCAL_WHISPER_SCRIPT)) {
    return { ok: false, reason: 'stt_not_configured' };
  }

  const localEndpoint = await ensureLocalWhisperServer(fetchImpl);
  if (localEndpoint) {
    try {
      const formData = new FormData();
      formData.append('file', new Blob([buf], { type: mimeType }), `whatsapp_voice.${ext}`);
      formData.append('model', 'whisper-1');
      formData.append('language', 'pt');
      const res = await fetchImpl(localEndpoint, {
        method: 'POST',
        body: formData,
        signal: AbortSignal.timeout(Math.min(35000, Math.max(10000, Number(timeoutMs) || 24000))),
      });
      if (res.ok) {
        const payload = await res.json().catch(() => null);
        const text = String(payload?.text || '').replace(/\s+/g, ' ').trim();
        if (text) return { ok: true, transcript: text, provider: 'local_python_server' };
      }
    } catch {}
  }

  const tmpPath = path.join(os.tmpdir(), `cg-wa-stt-${randomUUID()}.${ext}`);
  try {
    await writeFile(tmpPath, buf);
    const cliRes = await runPythonWhisperOnce({ tmpPath, timeoutMs });
    if (cliRes.ok && cliRes.transcript) {
      return { ok: true, transcript: cliRes.transcript, provider: 'local_python_cli' };
    }
    return { ok: false, reason: cliRes.reason || 'stt_not_configured' };
  } finally {
    await rm(tmpPath, { force: true }).catch(() => {});
  }
}

/**
 * Checks magic bytes for common WhatsApp/browser audio formats (.ogg/.opus, .mp3, .wav, .m4a/.mp4/.webm).
 */
