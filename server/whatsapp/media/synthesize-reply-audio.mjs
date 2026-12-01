import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readDotEnvSttKeys } from './read-stt-env.mjs';

export async function synthesizeWhatsappReplyAudio({
  text = '',
  fetchImpl = fetch,
  timeoutMs = 12000,
} = {}) {
  const cleanText = String(text || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
  if (cleanText.length < 3) {
    return { ok: false, reason: 'empty_text', audioBase64: '', mimeType: '' };
  }

  const envKeys = fetchImpl === fetch ? readDotEnvSttKeys() : {};
  const openaiKey = String(process.env.OPENAI_API_KEY || envKeys.OPENAI_API_KEY || '').trim();
  if (openaiKey && typeof fetchImpl === 'function') {
    try {
      const res = await fetchImpl('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'tts-1',
          voice: 'nova',
          input: cleanText,
          response_format: 'mp3',
        }),
        signal: AbortSignal.timeout(Math.min(18000, Math.max(4000, Number(timeoutMs) || 12000))),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 256) {
          return {
            ok: true,
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            provider: 'openai-tts',
          };
        }
      }
    } catch {
      // Fallback para sintetizador Windows local
    }
  }

  if (process.platform === 'win32') {
    const tmpWav = path.join(os.tmpdir(), `cg-tts-${randomUUID()}.wav`);
    const safeB64Text = Buffer.from(cleanText, 'utf8').toString('base64');
    const psCmd = [
      "Add-Type -AssemblyName System.Speech",
      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
      "$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'pt*' } | Select-Object -First 1",
      "if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }",
      `$t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${safeB64Text}'))`,
      `$s.SetOutputToWaveFile('${tmpWav.replace(/'/g, "''")}')`,
      "$s.Speak($t)",
      "$s.Dispose()",
    ].join('; ');

    try {
      const audioBuf = await new Promise((resolve) => {
        let done = false;
        const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
          windowsHide: true,
          stdio: 'ignore',
        });
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          try { child.kill(); } catch {}
          resolve(null);
        }, Math.min(12000, Number(timeoutMs) || 9000));
        child.on('error', () => {
          clearTimeout(timer);
          if (!done) { done = true; resolve(null); }
        });
        child.on('close', async (code) => {
          clearTimeout(timer);
          if (done) return;
          done = true;
          if (code !== 0 || !existsSync(tmpWav)) {
            resolve(null);
            return;
          }
          try {
            const { readFile } = await import('node:fs/promises');
            resolve(await readFile(tmpWav));
          } catch {
            resolve(null);
          }
        });
      });
      if (Buffer.isBuffer(audioBuf) && audioBuf.length > 256) {
        return {
          ok: true,
          audioBase64: audioBuf.toString('base64'),
          mimeType: 'audio/wav',
          provider: 'win-sapi',
        };
      }
    } finally {
      await rm(tmpWav, { force: true }).catch(() => {});
    }
  }

  return { ok: false, reason: 'tts_unavailable', audioBase64: '', mimeType: '' };
}
