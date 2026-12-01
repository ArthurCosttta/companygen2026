import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

export async function syncBrainDocsToContextDir(directory, ragDocuments = []) {
  const docsDir = path.join(directory, 'contexto', 'documentos');
  await mkdir(docsDir, { recursive: true, mode: 0o700 });
  const existing = await readdir(docsDir).catch(() => []);
  await Promise.all(
    existing
      .filter((f) => /^rag_[\w-]+\.txt$/i.test(f))
      .map((f) => rm(path.join(docsDir, f), { force: true }).catch(() => {})),
  );
  for (const doc of ragDocuments) {
    const safeId = String(doc.id || 'doc').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    if (!safeId) continue;
    const { writeFile } = await import('node:fs/promises');
    await writeFile(
      path.join(docsDir, `rag_${safeId}.txt`),
      `# ${doc.title}\n${doc.content}`,
      { mode: 0o600 },
    );
  }
}

/**
 * Grava notificação persistente na central de alertas da loja (whatsapp_events.json),
 * funcionando para pedidos da vitrine e alertas mesmo com o WhatsApp desconectado.
 */
