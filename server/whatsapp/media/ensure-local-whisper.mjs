import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { LOCAL_WHISPER_SCRIPT } from './config.mjs';
import { isOurWhisperHealth } from './whisper-health.mjs';
import { getPythonCandidates } from './python-candidates.mjs';
let localServerProcess = null;
let localServerStartingPromise = null;
let localServerUnsupported = false;
let activeLocalSttBaseUrl = '';

export async function ensureLocalWhisperServer(fetchImpl) {
  if (!existsSync(LOCAL_WHISPER_SCRIPT)) return '';
  if (activeLocalSttBaseUrl && (await isOurWhisperHealth(fetchImpl, activeLocalSttBaseUrl))) {
    return `${activeLocalSttBaseUrl}/v1/audio/transcriptions`;
  }

  const preferredPort = Number(process.env.LOCAL_STT_PORT || 8785);
  const candidatePorts = [...new Set([preferredPort, 8785, 8786, 8787])];
  for (const p of candidatePorts) {
    if (await isOurWhisperHealth(fetchImpl, `http://127.0.0.1:${p}`)) {
      activeLocalSttBaseUrl = `http://127.0.0.1:${p}`;
      return `${activeLocalSttBaseUrl}/v1/audio/transcriptions`;
    }
  }

  if (localServerUnsupported) return '';
  if (localServerStartingPromise) return localServerStartingPromise;

  localServerStartingPromise = (async () => {
    for (const port of candidatePorts) {
      const baseUrl = `http://127.0.0.1:${port}`;
      for (const bin of getPythonCandidates()) {
        const args = bin === 'py'
          ? ['-3', LOCAL_WHISPER_SCRIPT, '--serve', '--host', '127.0.0.1', '--port', String(port)]
          : [LOCAL_WHISPER_SCRIPT, '--serve', '--host', '127.0.0.1', '--port', String(port)];
        let exitedEarly = false;
        try {
          localServerProcess = spawn(bin, args, {
            windowsHide: true,
            stdio: 'ignore',
            detached: false,
          });
          localServerProcess.unref?.();
          localServerProcess.on('exit', () => {
            exitedEarly = true;
            localServerProcess = null;
          });
          localServerProcess.on('error', () => {
            exitedEarly = true;
            localServerProcess = null;
          });
        } catch {
          continue;
        }

        const deadline = Date.now() + 25000;
        while (Date.now() < deadline && !exitedEarly) {
          await new Promise((r) => setTimeout(r, 350));
          if (await isOurWhisperHealth(fetchImpl, baseUrl)) {
            activeLocalSttBaseUrl = baseUrl;
            return `${baseUrl}/v1/audio/transcriptions`;
          }
        }
        if (exitedEarly) break;
      }
    }
    return '';
  })().finally(() => {
    localServerStartingPromise = null;
  });

  return localServerStartingPromise;
}
