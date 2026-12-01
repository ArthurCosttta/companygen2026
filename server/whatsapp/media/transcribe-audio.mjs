import { MAX_AUDIO_BYTES, MAX_AUDIO_DURATION_SECONDS, DEFAULT_STT_TIMEOUT_MS, AUDIO_FALLBACK_MESSAGE } from './config.mjs';
import { detectAudioMagicFormat } from './detect-audio-format.mjs';
import { readDotEnvSttKeys } from './read-stt-env.mjs';
import { transcribeWithLocalPython } from './transcribe-local.mjs';

export async function transcribeWhatsappAudio({
  audioBase64 = '',
  audioBuffer = null,
  mimeType = 'audio/ogg',
  durationSeconds = 0,
  sttEndpointUrl = process.env.WHISPER_ENDPOINT_URL || '',
  sttApiKey = process.env.WHISPER_API_KEY || '',
  timeoutMs = DEFAULT_STT_TIMEOUT_MS,
  fetchImpl = fetch,
  allowLocalWhisper = process.env.ALLOW_LOCAL_WHISPER_ON_SERVER === '1',
} = {}) {
  let buf = Buffer.isBuffer(audioBuffer) ? audioBuffer : null;
  if (!buf && typeof audioBase64 === 'string' && audioBase64.trim()) {
    const cleanB64 = audioBase64.replace(/^data:audio\/[^;]+(?:;\s*[^;,]+)*;base64,/i, '').trim();
    buf = Buffer.from(cleanB64, 'base64');
  }

  if (!buf || buf.length < 16) {
    return {
      ok: false,
      reason: 'empty_or_corrupt_audio',
      transcript: '',
      fallbackMessage: AUDIO_FALLBACK_MESSAGE,
    };
  }

  if (buf.length > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      reason: 'audio_too_large',
      transcript: '',
      fallbackMessage: AUDIO_FALLBACK_MESSAGE,
      sizeBytes: buf.length,
    };
  }

  const dur = Number(durationSeconds || 0);
  if (Number.isFinite(dur) && dur > MAX_AUDIO_DURATION_SECONDS) {
    return {
      ok: false,
      reason: 'audio_too_long',
      transcript: '',
      fallbackMessage: AUDIO_FALLBACK_MESSAGE,
      durationSeconds: dur,
    };
  }

  const magic = detectAudioMagicFormat(buf);
  if (!magic) {
    return {
      ok: false,
      reason: 'unsupported_audio_magic',
      transcript: '',
      fallbackMessage: AUDIO_FALLBACK_MESSAGE,
    };
  }

  let cleanEndpoint = String(sttEndpointUrl || '').trim();
  let effectiveApiKey = String(sttApiKey || '').trim();
  let sttModel = 'whisper-1';

  if (!cleanEndpoint) {
    const envKeys = fetchImpl === fetch ? readDotEnvSttKeys() : {};
    const envWhisperUrl = String(process.env.WHISPER_ENDPOINT_URL || envKeys.WHISPER_ENDPOINT_URL || '').trim();
    const groqKey = String(process.env.GROQ_API_KEY || envKeys.GROQ_API_KEY || '').trim();
    const openaiKey = String(process.env.OPENAI_API_KEY || envKeys.OPENAI_API_KEY || '').trim();
    if (envWhisperUrl) {
      cleanEndpoint = envWhisperUrl;
      effectiveApiKey = effectiveApiKey || String(process.env.WHISPER_API_KEY || envKeys.WHISPER_API_KEY || '').trim();
    } else if (groqKey) {
      cleanEndpoint = 'https://api.groq.com/openai/v1/audio/transcriptions';
      effectiveApiKey = groqKey;
      sttModel = 'whisper-large-v3-turbo';
    } else if (openaiKey) {
      cleanEndpoint = 'https://api.openai.com/v1/audio/transcriptions';
      effectiveApiKey = openaiKey;
      sttModel = 'whisper-1';
    }
  }

  if (!cleanEndpoint) {
    let localFailureReason = 'stt_not_configured';
    if (fetchImpl === fetch && allowLocalWhisper) {
      const localRes = await transcribeWithLocalPython({
        buf,
        ext: magic.ext,
        mimeType: mimeType || magic.mime,
        timeoutMs,
        fetchImpl,
      });
      if (localRes.ok && localRes.transcript) {
        return {
          ok: true,
          transcript: localRes.transcript,
          format: magic.ext,
          sizeBytes: buf.length,
          provider: localRes.provider || 'local_python',
        };
      }
      localFailureReason = localRes.reason || 'local_stt_failed';
    }
    return {
      ok: false,
      reason: localFailureReason,
      transcript: '',
      fallbackMessage: AUDIO_FALLBACK_MESSAGE,
    };
  }

  try {
    const formData = new FormData();
    const blob = new Blob([buf], { type: mimeType || magic.mime });
    formData.append('file', blob, `whatsapp_voice.${magic.ext}`);
    formData.append('model', sttModel);
    formData.append('language', 'pt');

    const headers = {};
    if (effectiveApiKey) {
      headers.Authorization = `Bearer ${effectiveApiKey}`;
    }

    const res = await fetchImpl(cleanEndpoint, {
      method: 'POST',
      headers,
      body: formData,
      signal: AbortSignal.timeout(Math.min(12000, Math.max(1000, Number(timeoutMs) || DEFAULT_STT_TIMEOUT_MS))),
    });
    if (!res.ok) {
      return {
        ok: false,
        reason: `stt_http_${res.status}`,
        transcript: '',
        fallbackMessage: AUDIO_FALLBACK_MESSAGE,
      };
    }

    const payload = await res.json().catch(() => null);
    const text = String(payload?.text || payload?.transcript || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      return {
        ok: false,
        reason: 'empty_transcript',
        transcript: '',
        fallbackMessage: AUDIO_FALLBACK_MESSAGE,
      };
    }

    return {
      ok: true,
      transcript: text,
      format: magic.ext,
      sizeBytes: buf.length,
    };
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || /timeout|aborted/i.test(String(err?.message || ''));
    return {
      ok: false,
      reason: isTimeout ? 'stt_timeout' : 'stt_error',
      transcript: '',
      fallbackMessage: AUDIO_FALLBACK_MESSAGE,
    };
  }
}

/**
 * Matches an incoming WhatsApp product photo/caption against real catalog items.
 */
