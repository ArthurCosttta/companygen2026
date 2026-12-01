import { ensureLocalWhisperServer } from './ensure-local-whisper.mjs';

export async function prewarmLocalSttAndVision(fetchImpl = fetch) {
  if (process.env.NODE_TEST_CONTEXT || process.env.DISABLE_LOCAL_STT_PREWARM === '1') {
    return '';
  }
  return ensureLocalWhisperServer(fetchImpl).catch(() => '');
}
