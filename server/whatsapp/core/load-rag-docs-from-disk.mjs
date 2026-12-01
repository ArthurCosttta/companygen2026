import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

export async function loadRagDocsFromDisk(directory) {
  const docsDir = path.join(directory, 'contexto', 'documentos');
  try {
    const files = await readdir(docsDir);
    const docs = [];
    for (const file of files) {
      if (!file.endsWith('.txt') && !file.endsWith('.md')) continue;
      if (file.startsWith('rag_')) continue;
      const content = await readFile(path.join(docsDir, file), 'utf8').catch(() => '');
      if (!content.trim()) continue;
      docs.push({
        id: file,
        title: file.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
        content: content.trim(),
        category: 'Documento do Workspace',
      });
    }
    return docs;
  } catch {
    return [];
  }
}
