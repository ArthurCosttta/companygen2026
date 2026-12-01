export async function isOurWhisperHealth(fetchImpl, baseUrl) {
  try {
    const ping = await fetchImpl(`${baseUrl}/health`, { signal: AbortSignal.timeout(450) });
    if (!ping.ok) return false;
    const body = await ping.json().catch(() => null);
    return Boolean(body && body.ok === true && (body.service === 'companygen_stt' || typeof body.model === 'string'));
  } catch {
    return false;
  }
}
