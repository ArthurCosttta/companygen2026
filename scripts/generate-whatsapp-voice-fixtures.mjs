import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { synthesizeWhatsappReplyAudio } from '../server/whatsapp/media/synthesize-reply-audio.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/quality/fichas-teste-lojas/audio');
const cases = [
  ['01-advocacia', 'Fui demitido e queria saber o valor e a duração da consulta trabalhista. Também posso fazer por vídeo?'],
  ['02-estetica', 'Tenho a pele sensível. Quanto custa a limpeza de pele, quanto tempo dura e preciso de uma avaliação antes?'],
  ['03-b2b', 'Tenho uma loja pequena. Qual é o pedido mínimo do kit expositor e quando vocês entregam?'],
  ['04-moda', 'Gostei do Vestido Linho Aurora. Tem tamanho médio? Como funciona a troca se não servir?'],
  ['05-petshop', 'Meu cachorro é de porte médio e fica nervoso no banho. O que está incluído e quanto tempo demora?'],
  ['06-hamburgueria', 'Quero um Burger Brasa sem cebola para retirar hoje. Quanto custa e em quanto tempo fica pronto?'],
  ['07-tecnologia', 'Meu iPhone não liga. Quanto custa o diagnóstico e vocês apagam meus dados para consertar?'],
  ['08-floricultura', 'Quero mandar um Buquê Estação hoje. Vocês entregam no bairro Centro e podem colocar um cartão?'],
  ['09-odontologia', 'Quero marcar uma avaliação. Ela tem valor e quanto tempo dura? Tenho medo de sentir dor.'],
  ['10-cafeteria', 'O combo café e croissant tem opção sem leite? Posso reservar uma mesa para duas pessoas?'],
  ['11-farmacia-200', 'Vocês têm o creme hidratante CeraVe da foto? Quero confirmar preço e disponibilidade antes de pedir.'],
];

await mkdir(root, { recursive: true });
const priorKey = process.env.OPENAI_API_KEY;
process.env.OPENAI_API_KEY = '';
try {
  for (const [id, transcript] of cases) {
    const result = await synthesizeWhatsappReplyAudio({
      text: transcript,
      fetchImpl: async () => { throw new Error('external_tts_disabled'); },
    });
    if (!result.ok || result.mimeType !== 'audio/wav') throw new Error(`${id}: TTS local indisponível (${result.reason || result.mimeType})`);
    const wav = path.join(root, `${id}.wav`);
    const ogg = path.join(root, `${id}.ogg`);
    await writeFile(wav, Buffer.from(result.audioBase64, 'base64'));
    try {
      await execFileAsync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libopus', '-b:a', '24k', ogg]);
    } finally {
      await rm(wav, { force: true });
    }
    console.log(`${id}: ${ogg}`);
  }
  await writeFile(path.join(root, 'roteiros.json'), JSON.stringify(
    cases.map(([id, transcript]) => ({ id, transcript, audio: `${id}.ogg`, source: 'Windows SAPI local', status: 'gerado; transcrição e envio ao vivo pendentes' })),
    null, 2,
  ));
} finally {
  if (priorKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = priorKey;
}
