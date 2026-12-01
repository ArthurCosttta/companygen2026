import { transcribeWhatsappAudio } from './media/transcribe-audio.mjs';
import { AUDIO_FALLBACK_MESSAGE } from './media/config.mjs';

export async function handleTranscribeRoute(req, res, { readJson, send, ApiError, fetchImpl = fetch }) {
  if ((req.url || '').split('?')[0] !== '/api/whatsapp/ai/transcribe-audio') return false;
  if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
  const body = await readJson(req, 6 * 1024 * 1024);
  const result = await transcribeWhatsappAudio({
    audioBase64: body?.audioBase64 || '', mimeType: String(body?.mimeType || 'audio/ogg'),
    durationSeconds: Number(body?.durationSeconds || 0),
    sttEndpointUrl: process.env.WHISPER_ENDPOINT_URL || '', sttApiKey: process.env.WHISPER_API_KEY || '',
    timeoutMs: Number(body?.timeoutMs || (Number(body?.durationSeconds || 0) > 30 ? 20000 : 12000)),
    fetchImpl,
  });
  send(res, 200, {
    ok: result.ok, transcript: result.transcript || '', reason: result.reason || null,
    fallbackMessage: result.fallbackMessage || AUDIO_FALLBACK_MESSAGE, sizeBytes: result.sizeBytes || 0,
  });
  return true;
}
