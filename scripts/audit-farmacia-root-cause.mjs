import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessGenerationReadiness, assessGeneratedStorefront } from '../server/lib/pipeline-generation-audit.mjs';
import { getActivePromptDescriptor } from '../server/lib/prompt-registry.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'scratch', 'real-flow-farmacia-200');
const [brief, html, oldMetrics] = await Promise.all([
  readFile(path.join(out, 'store-brief.json'), 'utf8').then(JSON.parse),
  readFile(path.join(out, 'vitrine.html'), 'utf8'),
  readFile(path.join(out, 'package-metrics.json'), 'utf8').then(JSON.parse),
]);
const report = {
  schema: 'companygen-generation-trace/v1',
  run: 'farmacia-vale-claro-200',
  generatedWith: { promptId: oldMetrics.promptId, promptHash: oldMetrics.promptHash, model: oldMetrics.model },
  activeNow: getActivePromptDescriptor('estacao2_editorial_html_v18'),
  inputReview: assessGenerationReadiness(brief),
  outputReview: assessGeneratedStorefront(html, brief),
  causalChain: [
    'O prompt anterior classificava qualquer negócio de Saúde na arquitetura A de clínica e impunha hero 100vh, espresso, grão e faixa vinho.',
    'O dossiê fictício usado no teste tinha 200 SKUs, nenhum medicamento identificado e nenhuma foto de produto.',
    'A regra antiga permitia substituir a ausência de fotos por tipografia e mesh; não exigia prateleira fotográfica de farmácia.',
    'O input do gerador reduzia catálogos grandes a 24 itens; a amostra anterior favorecia as primeiras linhas e escondia a proporção real entre medicamentos e cuidados.',
    'As fotos inline eram representadas ao modelo por tokens opacos de URL; o prompt não explicava que o modelo não podia avaliar visualmente essas imagens.',
    'O perfil demonstrativo não tinha fachada, endereço, horário nem sinais específicos de atendimento da farmácia; a copy acabava genérica mesmo com HTML funcional.',
    'A revisão anterior só comprovava HTML/CSS, SKUs, interações e viewport; não rejeitava arquitetura errada nem ausência de imagens.',
    'As telas extras usavam a mesma mecânica genérica de varejo, sem escolha específica de farmácia.',
  ],
};
await writeFile(path.join(out, 'root-cause-trace.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
