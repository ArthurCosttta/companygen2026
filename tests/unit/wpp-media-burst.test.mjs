import test from 'node:test';
import assert from 'node:assert/strict';
import { createBurstDebounceAccumulator } from '../../shared/sofia/debounce-accumulator.mjs';
import { classifyAndRespondWithLocalAi } from '../../server/whatsapp/core/index.mjs';
import { buildVisionContent } from '../../server/whatsapp/build-vision-content.mjs';

test('agrupamento preserva duas fotos e o texto na ordem da conversa', async () => {
  const flushed = [];
  const acc = createBurstDebounceAccumulator({
    debounceMs: 20,
    maxWaitMs: 100,
    onFlush: (_key, text, meta) => flushed.push({ text, meta }),
  });
  const first = 'data:image/png;base64,AA==';
  const second = 'data:image/png;base64,BB==';
  acc.enqueue('cliente-1', '[Foto 1]', { imageBase64: first, lastMsgDedupeKey: 'a' });
  acc.enqueue('cliente-1', '[Foto 2]', { imageBase64: second, lastMsgDedupeKey: 'b' });
  acc.enqueue('cliente-1', 'Qual delas é o produto?', { lastMsgDedupeKey: 'c' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(flushed.length, 1);
  assert.deepEqual(flushed[0].meta.imageBase64List, [first, second]);
  assert.match(flushed[0].text, /Qual delas/);
});

test('mais de três fotos não seguem parcialmente para o modelo sem aviso', async () => {
  const flushed = [];
  const acc = createBurstDebounceAccumulator({
    debounceMs: 20,
    maxWaitMs: 100,
    onFlush: (_key, _text, meta) => flushed.push(meta),
  });
  for (let index = 0; index < 4; index += 1) {
    acc.enqueue('cliente-2', `Foto ${index + 1}`, { imageBase64: `data:image/png;base64,${index}A==` });
  }
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(flushed.length, 1);
  assert.equal(flushed[0].imageBase64List.length, 3);
  assert.equal(flushed[0].imageFailed, true);
});

test('pedido de visão preserva duas fotos e ignora descrição inventada', () => {
  const content = buildVisionContent('Qual das duas fotos é o produto?\n[Descrição visual da foto enviada]: "produto inventado"', [
    'data:image/png;base64,AA==', 'data:image/png;base64,BB==',
  ]);
  assert.deepEqual(content.filter((part) => part.type === 'image_url').map((part) => part.image_url.url), [
    'data:image/png;base64,AA==', 'data:image/png;base64,BB==',
  ]);
  assert.doesNotMatch(content[0].text, /produto inventado/);
});

test('falha de extração pede reenvio sem atribuir conteúdo à foto', async () => {
  const result = await classifyAndRespondWithLocalAi({
    messageText: 'Essa foto mostra o produto correto?',
    imageFailed: true,
    skipGlm: true,
    skipOllama: true,
  });
  assert.equal(result.modelUsed, 'image-unavailable');
  assert.match(result.replyText, /Não consegui abrir sua foto/);
  assert.doesNotMatch(result.replyText, /identifiquei|vejo na foto|é o produto correto/i);
});
