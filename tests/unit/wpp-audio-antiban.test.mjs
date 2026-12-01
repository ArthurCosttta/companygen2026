import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkAntiBanRateLimit,
  normalizeBrainConfig,
  recordAntiBanReply,
} from '../../server/whatsapp/core/index.mjs';
import { synthesizeWhatsappReplyAudio } from '../../server/whatsapp/media/synthesize-reply-audio.mjs';

test('normalizeBrainConfig preserves replyAudioOnVoice and antiBan bounds', () => {
  const cfg = normalizeBrainConfig({
    replyAudioOnVoice: false,
    antiBan: {
      enabled: true,
      maxRepliesPer15s: 2,
      maxRepliesPerMinute: 10,
      minReadDelayMs: 2000,
      maxReadDelayMs: 5000,
      maxBubbles: 1,
    },
  });

  assert.equal(cfg.replyAudioOnVoice, false);
  assert.equal(cfg.antiBan.enabled, true);
  assert.equal(cfg.antiBan.maxRepliesPer15s, 2);
  assert.equal(cfg.antiBan.maxRepliesPerMinute, 10);
  assert.equal(cfg.antiBan.minReadDelayMs, 2000);
  assert.equal(cfg.antiBan.maxReadDelayMs, 5000);
  assert.equal(cfg.antiBan.maxBubbles, 1);
});

test('checkAntiBanRateLimit enforces burst limit and respects disabled mode', () => {
  const dir = `unit-${Date.now()}`;
  const thread = '5531999998888';
  const baseNow = 1_700_000_000_000;

  recordAntiBanReply(dir, thread, baseNow);
  recordAntiBanReply(dir, thread, baseNow + 1000);

  const limited = checkAntiBanRateLimit(
    dir,
    thread,
    { enabled: true, maxRepliesPer15s: 2, maxRepliesPerMinute: 10 },
    baseNow + 2000,
  );
  assert.equal(limited.allowed, false);
  assert.ok(limited.cooldownSeconds >= 5);

  const disabled = checkAntiBanRateLimit(
    dir,
    thread,
    { enabled: false, maxRepliesPer15s: 1 },
    baseNow + 2000,
  );
  assert.equal(disabled.allowed, true);
});

test('synthesizeWhatsappReplyAudio generates non-empty base64 WAV audio or rejects empty text', async () => {
  const empty = await synthesizeWhatsappReplyAudio({ text: '' });
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'empty_text');

  if (process.platform === 'win32') {
    const res = await synthesizeWhatsappReplyAudio({
      text: 'Olá, temos o produto em estoque no Pix por R$ 89,90.',
      timeoutMs: 12000,
    });
    assert.equal(res.ok, true);
    assert.ok(res.audioBase64.length > 200);
    assert.equal(res.mimeType, 'audio/wav');
  }
});
