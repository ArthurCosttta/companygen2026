import { DEFAULT_ESCALATION_KEYWORDS, DEFAULT_SOFIA_BRAIN } from './brain-defaults.mjs';
import { sanitizePhoneDigits } from './sanitize-phone.mjs';

export function normalizeBrainConfig(raw = {}) {
  const safe = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const toneAllowed = new Set(['proximo', 'formal', 'direto', 'consultivo']);
  const tone = toneAllowed.has(safe.tone) ? safe.tone : 'proximo';
  const autonomyAllowed = new Set(['sugestao', 'misto', 'autonomo']);
  const autonomyMode = autonomyAllowed.has(safe.autonomyMode) ? safe.autonomyMode : 'misto';
  const keywordsRaw = Array.isArray(safe.escalationKeywords)
    ? safe.escalationKeywords
    : DEFAULT_ESCALATION_KEYWORDS;
  const escalationKeywords = keywordsRaw
    .map((k) => String(k || '').trim())
    .filter((k) => k.length >= 2)
    .slice(0, 60);

  const ragRaw = Array.isArray(safe.ragDocuments) ? safe.ragDocuments : [];
  const ragDocuments = ragRaw
    .filter((doc) => doc && typeof doc.title === 'string' && typeof doc.content === 'string')
    .map((doc, idx) => ({
      id: String(doc.id || `doc-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60) || `doc-${idx + 1}`,
      title: String(doc.title).trim().slice(0, 120) || `Documento ${idx + 1}`,
      content: String(doc.content).trim().slice(0, 50000),
      category: String(doc.category || 'Política da Loja').trim().slice(0, 80) || 'Política da Loja',
      updatedAt: String(doc.updatedAt || new Date().toISOString()),
    }))
    .filter((doc) => doc.content.length > 0)
    .slice(0, 40);

  const rawAntiBan = safe.antiBan && typeof safe.antiBan === 'object' ? safe.antiBan : {};
  const antiBan = {
    enabled: rawAntiBan.enabled !== false,
    maxRepliesPer15s: Math.max(1, Math.min(10, Math.round(Number(rawAntiBan.maxRepliesPer15s) || 3))),
    maxRepliesPerMinute: Math.max(2, Math.min(40, Math.round(Number(rawAntiBan.maxRepliesPerMinute) || 12))),
    minReadDelayMs: Math.max(400, Math.min(8000, Math.round(Number(rawAntiBan.minReadDelayMs) || 1500))),
    maxReadDelayMs: Math.max(1000, Math.min(12000, Math.round(Number(rawAntiBan.maxReadDelayMs) || 4000))),
    maxBubbles: Math.max(1, Math.min(3, Math.round(Number(rawAntiBan.maxBubbles) || 2))),
  };

  return {
    enabled: safe.enabled !== false,
    modelName: String(safe.modelName || DEFAULT_SOFIA_BRAIN.modelName).trim().slice(0, 80) || DEFAULT_SOFIA_BRAIN.modelName,
    systemPrompt: String(safe.systemPrompt || '').trim().slice(0, 8000),
    autoReplyWhenConnected: safe.autoReplyWhenConnected !== false,
    replyAudioOnVoice: safe.replyAudioOnVoice !== false,
    antiBan,
    tone,
    autonomyMode,
    workingHoursNotice: String(safe.workingHoursNotice || DEFAULT_SOFIA_BRAIN.workingHoursNotice).trim().slice(0, 160),
    safeTestMode: safe.safeTestMode === true,
    safeTestPhone: sanitizePhoneDigits(safe.safeTestPhone || ''),
    escalationKeywords: escalationKeywords.length > 0 ? escalationKeywords : [...DEFAULT_ESCALATION_KEYWORDS],
    escalateOnDiscount: safe.escalateOnDiscount !== false,
    escalateOnComplaintOrRefund: safe.escalateOnComplaintOrRefund !== false,
    escalateOnOutOfCatalogDoubt: safe.escalateOnOutOfCatalogDoubt !== false,
    escalateOnHighTicketCustom: safe.escalateOnHighTicketCustom !== false,
    ragDocuments,
    updatedAt: safe.updatedAt ? String(safe.updatedAt) : null,
  };
}
