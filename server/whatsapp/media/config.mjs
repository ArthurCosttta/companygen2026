import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
export const MAX_AUDIO_DURATION_SECONDS = 60;
export const DEFAULT_STT_TIMEOUT_MS = 24000;
export const AUDIO_FALLBACK_MESSAGE = 'Não consegui ouvir seu áudio agora, pode mandar rapidinho por texto?';
export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const LOCAL_WHISPER_SCRIPT = path.resolve(SCRIPT_DIR, '..', '..', '..', 'scripts', 'transcribe_audio.py');
