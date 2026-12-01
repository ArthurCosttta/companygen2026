import JSON5 from 'json5';
import { parseStrictJsonFromLlm } from '../../shared/store-brief/store-brief-schema.mjs';

function extractObject(text) {
  const fenced = text.match(/```(?:json|json5)?\s*([\s\S]*?)```/i);
  const source = fenced ? fenced[1].trim() : text.trim();
  const start = source.indexOf('{');
  if (start < 0) throw new Error('A resposta não contém um objeto JSON.');
  let depth = 0;
  let quoted = false;
  let quote = '';
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quoted = false;
    } else if (char === '"' || char === "'") { quoted = true; quote = char; }
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error('O objeto JSON terminou antes da chave de fechamento.');
}

function escapeLiteralNewlinesInStrings(text) {
  let quoted = false;
  let quote = '';
  let escaped = false;
  let result = '';
  for (const char of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quoted = false;
      if (char === '\n') { result += '\\n'; continue; }
      if (char === '\r') continue;
    } else if (char === '"' || char === "'") { quoted = true; quote = char; }
    result += char;
  }
  return result;
}

export function parseOnboardingQuestionsResponse(raw) {
  const text = String(raw || '').trim();
  if (!text) return { data: null, mode: 'none', error: 'A resposta do modelo está vazia.' };
  let strictError = '';
  try {
    const data = parseStrictJsonFromLlm(text);
    if (data && typeof data === 'object') return { data, mode: 'strict', error: '' };
  } catch (error) { strictError = String(error?.message || error); }
  try {
    const data = JSON5.parse(escapeLiteralNewlinesInStrings(extractObject(text)));
    if (data && typeof data === 'object') return { data, mode: 'repaired_json5', error: '' };
    return { data: null, mode: 'none', error: 'A resposta não contém um objeto de perguntas.' };
  } catch (error) {
    return { data: null, mode: 'none', error: `JSON estrito: ${strictError || 'objeto ausente'}; recuperação: ${String(error?.message || error)}`.slice(0, 500) };
  }
}
