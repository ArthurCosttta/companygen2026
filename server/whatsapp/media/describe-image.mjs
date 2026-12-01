import { existsSync } from 'node:fs';
import { LOCAL_WHISPER_SCRIPT } from './config.mjs';
import { ensureLocalWhisperServer } from './ensure-local-whisper.mjs';

export async function describeWhatsappImage({
  imageBase64 = '',
  question = '',
  timeoutMs = 45000,
  fetchImpl = fetch,
  allowLocalVision = process.env.ALLOW_LOCAL_WHISPER_ON_SERVER === '1',
} = {}) {
  if (!allowLocalVision) {
    return { ok: false, reason: 'vision_local_disabled_for_client', description: '' };
  }
  const rawImg = String(imageBase64 || '').trim();
  if (!rawImg || !existsSync(LOCAL_WHISPER_SCRIPT)) {
    return { ok: false, reason: 'vision_local_unavailable', description: '' };
  }
  const cleanB64 = rawImg.replace(/^data:image\/[^;]+(?:;\s*[^;,]+)*;base64,/i, '').trim();
  const buf = Buffer.from(cleanB64, 'base64');
  if (!buf || buf.length < 32) {
    return { ok: false, reason: 'empty_image', description: '' };
  }
  const sttEndpoint = await ensureLocalWhisperServer(fetchImpl);
  if (!sttEndpoint) {
    return { ok: false, reason: 'local_vision_server_down', description: '' };
  }
  const visionUrl = sttEndpoint.replace(/\/v1\/audio\/transcriptions$/i, '/v1/vision/describe');
  try {
    const formData = new FormData();
    formData.append('file', new Blob([buf], { type: 'image/jpeg' }), 'whatsapp_photo.jpg');
    if (question) formData.append('question', String(question).slice(0, 120));
    const res = await fetchImpl(visionUrl, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(Math.max(10000, Number(timeoutMs) || 28000)),
    });
    if (!res.ok) return { ok: false, reason: `local_vision_${res.status}`, description: '' };
    const payload = await res.json().catch(() => null);
    const description = String(payload?.description || '').replace(/\s+/g, ' ').trim();
    if (!description) return { ok: false, reason: 'empty_caption', description: '' };
    return { ok: true, description, model: String(payload?.model || 'blip-local') };
  } catch (err) {
    return { ok: false, reason: err?.message || 'local_vision_failed', description: '' };
  }
}
