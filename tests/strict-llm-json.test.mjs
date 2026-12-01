import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStrictJsonFromLlm } from '../shared/store-brief/store-brief-schema.mjs';

test('lê o primeiro JSON completo sem confundir chaves em texto ou saída repetida', () => {
  const value = { status: 'ready', note: 'Peça com {botões} e \\"aspas\\"' };
  const raw = `${JSON.stringify(value)}\n${JSON.stringify({ status: 'duplicate' })}`;
  assert.deepEqual(parseStrictJsonFromLlm(raw), value);
  assert.deepEqual(parseStrictJsonFromLlm('```json\n' + JSON.stringify(value) + '\n```'), value);
  assert.equal(parseStrictJsonFromLlm('{"status":"ready"'), null);
});
