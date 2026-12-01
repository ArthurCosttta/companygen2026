import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { synthesizeWhatsappReplyAudio } from '../server/whatsapp/media/synthesize-reply-audio.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
const previousKey = process.env.OPENAI_API_KEY;
process.env.OPENAI_API_KEY = '';
let generated = 0;
try {
  for (const profile of manifest.profiles) {
    const dir = path.join(root, path.dirname(profile.file));
    const scripts = JSON.parse(await readFile(path.join(dir, 'audios.json'), 'utf8'));
    for (const audio of scripts) {
      const wav = path.join(dir, `${audio.id}.wav`);
      const ogg = path.join(dir, audio.file);
      const tts = await synthesizeWhatsappReplyAudio({ text: audio.text, fetchImpl: async () => { throw new Error('external_tts_disabled'); } });
      if (!tts.ok || tts.mimeType !== 'audio/wav') throw new Error(`${profile.name}/${audio.id}: ${tts.reason || 'TTS local indisponível'}`);
      await writeFile(wav, Buffer.from(tts.audioBase64, 'base64'));
      try { await execFileAsync('ffmpeg', ['-y','-loglevel','error','-i',wav,'-c:a','libopus','-b:a','24k',ogg]); }
      finally { await rm(wav, { force: true }); }
      audio.status = 'ARQUIVO_GERADO_TRANSCRICAO_PENDENTE';
      generated++;
    }
    await writeFile(path.join(dir, 'audios.json'), JSON.stringify(scripts, null, 2));
    console.log(`${profile.name}: ${scripts.length} áudios OGG locais`);
  }
} finally {
  if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousKey;
}
console.log(JSON.stringify({ generated, expected: manifest.profiles.length * 3, status: 'arquivos criados; envio/transcrição de ponta a ponta ainda pendentes' }));
