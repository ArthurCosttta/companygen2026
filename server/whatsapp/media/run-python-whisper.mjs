import { spawn } from 'node:child_process';
import { getPythonCandidates } from './python-candidates.mjs';
import { LOCAL_WHISPER_SCRIPT } from './config.mjs';

export function runPythonWhisperOnce({ tmpPath, timeoutMs = 15000 }) {
  const candidates = getPythonCandidates();
  return new Promise((resolve) => {
    let idx = 0;
    const tryNext = () => {
      if (idx >= candidates.length) {
        resolve({ ok: false, reason: 'python_not_found' });
        return;
      }
      const bin = candidates[idx++];
      const args = bin === 'py'
        ? ['-3', LOCAL_WHISPER_SCRIPT, tmpPath, '--json', '--language', 'pt']
        : [LOCAL_WHISPER_SCRIPT, tmpPath, '--json', '--language', 'pt'];
      let stdout = '';
      let stderr = '';
      let settled = false;
      let child;
      try {
        child = spawn(bin, args, {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch {
        tryNext();
        return;
      }
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { child.kill(); } catch {}
        resolve({ ok: false, reason: 'stt_timeout' });
      }, Math.min(45000, Math.max(8000, Number(timeoutMs) || 24000)));

      child.stdout?.on('data', (chunk) => {
        stdout += String(chunk);
      });
      child.stderr?.on('data', (chunk) => {
        stderr += String(chunk);
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        if (err?.code === 'ENOENT') {
          tryNext();
        } else {
          resolve({ ok: false, reason: 'python_spawn_error' });
        }
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        if (code !== 0) {
          resolve({ ok: false, reason: `python_exit_${code}`, stderr: stderr.slice(0, 200) });
          return;
        }
        const lines = stdout.trim().split(/\r?\n/).reverse();
        for (const line of lines) {
          const clean = line.trim();
          if (!clean.startsWith('{')) continue;
          try {
            const parsed = JSON.parse(clean);
            const text = String(parsed?.text || '').replace(/\s+/g, ' ').trim();
            if (text) {
              resolve({ ok: true, transcript: text });
              return;
            }
          } catch {}
        }
        resolve({ ok: false, reason: 'empty_transcript' });
      });
    };
    tryNext();
  });
}

