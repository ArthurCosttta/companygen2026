import type { FormulaV9Document } from '@/schemas/formula-v9.schema';
import type { NodeStyleOverride, NodeStylesConfig } from './AtomicSectionRenderers';

export interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface AncestorChainItem {
  id: string;
  nodePath?: string;
  label: string;
  editableProps: string[];
  currentImageUrl?: string;
  currentText?: string;
  rect: RectBox;
}

export interface TargetRect extends RectBox {
  id: string;
  nodePath?: string;
  label: string;
  ancestorChain: AncestorChainItem[];
  editableProps: string[];
  currentImageUrl?: string;
  currentText?: string;
}

export type InspectorTab = 'text' | 'image' | 'direction' | 'component';

export interface PropPatchPayload {
  nodePath?: string;
  inlineText?: string;
  style?: NodeStyleOverride;
  hideNodePath?: string;
  unhideAll?: boolean;
  surfacePreset?: 'light' | 'cream' | 'dark';
  moveDirection?: 'up' | 'down';
  groupDisplayMode?: 'only_selected' | 'prioritize';
  selectedSkuIds?: string[];
}

export const ROLE_LABELS_PT: Record<string, string> = {
  hero_stage: 'Capa em Tela Cheia',
  hero_split: 'Capa Editorial Split',
  hero_centered: 'Capa Centralizada',
  kinetic_ribbon: 'Faixa Animada (Provas)',
  bento_spotlight: 'Destaques Bento',
  split_story: 'História & Diferenciais',
  dark_glass_vault: 'Cofre Exclusivo Escuro',
  sticky_lookbook: 'Lookbook Editorial',
  coupled_media_grid: 'Portais de Categorias',
  split_curtain_portals: 'Portais de Categorias',
  embedded_banner: 'Banner & Ticket Cupom',
  scratch_reward: 'Ticket Cupom Interativo',
  open_columns_strip: 'Colunas de Confiança',
  catalog_full_grid: 'Grade do Catálogo',
  anchor_footer: 'Rodapé da Loja',
  campaign_christmas_hero: 'Hero Natal + Cupom',
  campaign_christmas_checkpoints: 'Trilha Checkpoints',
  campaign_blackfriday_hero: 'Hero Black Friday',
  campaign_blackfriday_drop: 'Drop Black Friday',
  campaign_blackfriday_terms: 'Regras do Lote',
  clinic_editorial_hero: 'Hero Consultório',
  clinic_symptom_map: 'Mapa Interativo',
  clinic_specialists_deck: 'Equipe de Especialistas',
  clinic_pricing_tiers: 'Planos Numerados',
  clinic_case_scoreboard: 'Placar Antes e Depois',
  interactive_image_text_stage: 'Palco Imagem + Texto',
  bundle_builder_calculator: 'Montador de Combo',
  calendar_delivery_slots: 'Agenda / Entregas',
  HeroSection: 'Capa da Loja',
  DifferentialsStrip: 'Faixa de Diferenciais',
  EditorialMediaSplit: 'História & Mídia',
  StepsTimeline: 'Etapas / Linha do Tempo',
  HighlightsGrid: 'Grade de Destaques',
  CatalogGrid: 'Catálogo Completo',
  InteractiveExperience: 'Simulador / Experiência',
  TestimonialsCarousel: 'Depoimentos',
  FaqAccordion: 'Perguntas Frequentes',
  ContextualFaq: 'Perguntas Frequentes',
  ComplementaryBundles: 'Kits Complementares',
  ClosingScheduleSplit: 'Horários & Atendimento',
  RichFooter: 'Rodapé',
};

export const SECTION_DEFAULT_PROPS = ['bgColor', 'textAlign', 'columns', 'sectionMove', 'sectionDelete'];

export const SURFACE_PRESETS = [
  { id: 'light' as const, label: 'Claro', bgHex: '#FFFFFF', inkHex: '#0F172A', mutedHex: '#475569', isDark: false },
  { id: 'cream' as const, label: 'Creme', bgHex: '#FBF6EE', inkHex: '#0F172A', mutedHex: '#475569', isDark: false },
  { id: 'dark' as const, label: 'Escuro', bgHex: '#18181B', inkHex: '#F8FAFC', mutedHex: '#CBD5E1', isDark: true },
];

export function extractRect(el: HTMLElement): RectBox {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

export function extractReadableText(el: HTMLElement): string {
  if (el.tagName === 'IMG' || el.querySelector(':scope > img')) {
    return '';
  }
  const raw = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  return raw.slice(0, 220);
}

export function parseEditProps(raw: string | null): string[] {
  if (!raw) return ['text', 'fontSize', 'textColor'];
  return raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

export function findInspectableTarget(
  startNode: Element | null,
  rootEl: HTMLElement | null,
): TargetRect | null {
  if (!startNode || !rootEl) return null;
  if (startNode.closest('[data-ai-inspector-hud="true"]')) return null;

  const nodeElements: Array<{
    el: HTMLElement;
    nodePath: string;
    label: string;
    editableProps: string[];
    currentImageUrl?: string;
    currentText?: string;
  }> = [];

  let sectionEl: HTMLElement | null = null;
  let sectionId = '';
  let sectionLabel = '';

  let cur: Element | null = startNode;
  while (cur && cur !== rootEl) {
    if (cur instanceof HTMLElement) {
      const atomicTestId = cur.getAttribute('data-testid') || '';
      const atomicRole = cur.getAttribute('data-atomic-role') || '';
      if (atomicTestId.startsWith('atomic-sec-')) {
        sectionEl = cur;
        sectionId = atomicTestId.replace(/^atomic-sec-/, '');
        sectionLabel = ROLE_LABELS_PT[atomicRole] || atomicRole || sectionId;
        break;
      }
      const inspectId = cur.getAttribute('data-inspect-section');
      if (inspectId) {
        const rawType = cur.getAttribute('data-inspect-type') || inspectId;
        if (rawType === 'HeaderNav') {
          cur = cur.parentElement;
          continue;
        }
        sectionEl = cur;
        sectionId = inspectId;
        sectionLabel = ROLE_LABELS_PT[rawType] || rawType;
        break;
      }

      const nodePath = cur.getAttribute('data-node-path');
      if (nodePath) {
        const nodeLabel = cur.getAttribute('data-node-label') || nodePath;
        const editProps = parseEditProps(cur.getAttribute('data-edit-props'));
        const imgEl = cur.tagName === 'IMG' ? (cur as HTMLImageElement) : cur.querySelector('img');
        const imgUrl = imgEl?.getAttribute('src') || undefined;
        nodeElements.push({
          el: cur,
          nodePath,
          label: nodeLabel,
          editableProps: editProps,
          currentImageUrl: imgUrl,
          currentText: extractReadableText(cur),
        });
      }
    }
    cur = cur.parentElement;
  }

  if (!sectionEl || !sectionId) return null;

  const sectionFirstImg = sectionEl.querySelector('img')?.getAttribute('src') || undefined;
  const sectionItem: AncestorChainItem = {
    id: sectionId,
    label: sectionLabel,
    editableProps: SECTION_DEFAULT_PROPS,
    currentImageUrl: sectionFirstImg,
    rect: extractRect(sectionEl),
  };

  // nodeElements was collected deepest -> outermost; reverse so chain goes Section -> Card -> Element
  const orderedNodes = [...nodeElements].reverse().map((n) => ({
    id: sectionId,
    nodePath: n.nodePath,
    label: n.label,
    editableProps: n.editableProps,
    currentImageUrl: n.currentImageUrl ?? sectionFirstImg,
    currentText: n.currentText,
    rect: extractRect(n.el),
  }));

  const ancestorChain: AncestorChainItem[] = [sectionItem, ...orderedNodes];
  const deepest = ancestorChain[ancestorChain.length - 1];

  return {
    id: sectionId,
    nodePath: deepest.nodePath,
    label: deepest.label,
    ancestorChain,
    editableProps: deepest.editableProps,
    currentImageUrl: deepest.currentImageUrl,
    currentText: deepest.currentText,
    ...deepest.rect,
  };
}

export function deepCloneDoc(doc: FormulaV9Document): FormulaV9Document {
  return JSON.parse(JSON.stringify(doc)) as FormulaV9Document;
}

export function syncSubpageIntoPages(
  doc: FormulaV9Document,
  pageFilename?: string,
): FormulaV9Document {
  if (!pageFilename || !Array.isArray(doc.pages)) return doc;
  return {
    ...doc,
    pages: doc.pages.map((pg) =>
      pg.filename === pageFilename
        ? {
            ...pg,
            sections: doc.sections,
            ...(doc.atomicBlueprint ? { atomicBlueprint: doc.atomicBlueprint } : {}),
          }
        : pg,
    ),
  };
}

export function applyNodeStyleMerge(
  prevStyles: NodeStylesConfig | undefined,
  nodePath: string,
  stylePatch?: NodeStyleOverride,
  hideNodePath?: string,
  unhideAll?: boolean,
): NodeStylesConfig {
  const next: NodeStylesConfig = prevStyles ? { ...prevStyles } : {};
  const prevNodes = (next.nodes && typeof next.nodes === 'object' ? { ...next.nodes } : {}) as Record<
    string,
    NodeStyleOverride
  >;

  if (stylePatch && Object.keys(stylePatch).length > 0) {
    const existing = prevNodes[nodePath] || {};
    prevNodes[nodePath] = { ...existing, ...stylePatch };
    next.nodes = prevNodes;
  }

  let hiddenList = Array.isArray(next.hiddenNodes) ? [...next.hiddenNodes] : [];
  if (unhideAll) {
    hiddenList = [];
  } else if (hideNodePath && !hiddenList.includes(hideNodePath)) {
    hiddenList.push(hideNodePath);
  }
  next.hiddenNodes = hiddenList;
  return next;
}

export function applyInlineTextToClassicConfig(
  cfg: Record<string, any>,
  nodePath: string | undefined,
  text: string,
): Record<string, any> {
  const next = { ...cfg };
  if (
    !nodePath ||
    nodePath === 'hero.title' ||
    nodePath === 'catalog.title' ||
    nodePath === 'highlights.title' ||
    nodePath === 'editorial.title' ||
    nodePath === 'schedule.title'
  ) {
    next.title = text;
    return next;
  }
  if (
    nodePath === 'hero.subtitle' ||
    nodePath === 'catalog.subtitle' ||
    nodePath === 'highlights.subtitle' ||
    nodePath === 'schedule.subtitle'
  ) {
    next.subtitle = text;
    return next;
  }
  if (nodePath === 'editorial.body') {
    next.body = text;
    return next;
  }
  if (nodePath === 'footer.tagline') {
    next.tagline = text;
    return next;
  }
  if (nodePath === 'schedule.eyebrow') {
    next.eyebrow = text;
    return next;
  }
  if (nodePath === 'schedule.whatsappHeading') {
    next.whatsappHeading = text;
    return next;
  }
  if (nodePath === 'schedule.cta') {
    next.ctaLabel = text;
    return next;
  }
  if (nodePath === 'hero.cta') {
    next.primaryCta = { ...(next.primaryCta || { href: '#catalogo' }), label: text };
    return next;
  }
  if (nodePath === 'hero.secondaryCta') {
    next.secondaryCta = { ...(next.secondaryCta || { action: 'whatsapp.send_summary' }), label: text };
    return next;
  }
  if (nodePath.startsWith('schedule.slot.') && Array.isArray(next.slots)) {
    const idx = Number(nodePath.split('.').pop());
    if (!Number.isNaN(idx) && idx >= 0 && idx < next.slots.length) {
      next.slots = next.slots.map((s: string, i: number) => (i === idx ? text : s));
    }
    return next;
  }
  if (nodePath.startsWith('differentials.item.') && Array.isArray(next.items)) {
    const parts = nodePath.split('.');
    const idx = Number(parts[2]);
    const field = parts[3];
    if (!Number.isNaN(idx) && next.items[idx]) {
      next.items = next.items.map((it: any, i: number) =>
        i === idx ? { ...it, [field === 'text' ? 'text' : 'title']: text } : it,
      );
    }
    return next;
  }
  if (nodePath.startsWith('highlights.card.') && Array.isArray(next.cards)) {
    const parts = nodePath.split('.');
    const idx = Number(parts[2]);
    const field = parts[3];
    if (!Number.isNaN(idx) && next.cards[idx]) {
      next.cards = next.cards.map((c: any, i: number) =>
        i === idx
          ? {
              ...c,
              [field === 'cta' ? 'ctaLabel' : field === 'description' ? 'description' : 'title']: text,
            }
          : c,
      );
    }
    return next;
  }
  if (nodePath.startsWith('catalog.card.') && nodePath.endsWith('.cta')) {
    next.itemActionLabel = text;
    return next;
  }
  return next;
}

export function applyInlineTextToAtomicSection(
  sec: Record<string, any>,
  nodePath: string | undefined,
  text: string,
): Record<string, any> {
  const next = { ...sec };
  const slots = Array.isArray(next.textSlots) ? [...next.textSlots] : [];

  if (nodePath === 'hero.cta' || nodePath === 'section.cta') {
    next.content = { ...(next.content || {}), ctaPrimaryLabel: text.slice(0, 48) };
    return next;
  }

  if (nodePath?.startsWith('differentials.item.')) {
    const idx = Number(nodePath.split('.').pop());
    if (!Number.isNaN(idx) && slots[idx]?.micro) {
      const m = [...slots[idx].micro];
      m[2] = text;
      slots[idx] = { ...slots[idx], micro: m };
      next.textSlots = slots;
    }
    return next;
  }

  const isSubTarget =
    nodePath === 'hero.subtitle' ||
    nodePath === 'section.subtitle' ||
    nodePath === 'catalog.subtitle' ||
    nodePath === 'highlights.subtitle' ||
    nodePath === 'editorial.body';

  if (nodePath === 'editorial.body' && Array.isArray(next.content?.storyParagraphs)) {
    next.content = {
      ...(next.content || {}),
      storyParagraphs: [text, ...next.content.storyParagraphs.slice(1)],
    };
  }

  let updated = false;
  next.textSlots = slots.map((slot) => {
    const m = Array.isArray(slot?.micro) ? [...slot.micro] : null;
    if (!m) return slot;
    if (!isSubTarget && (m[1] === 'display' || m[1] === 'heading')) {
      m[2] = text.slice(0, 140);
      updated = true;
    } else if (isSubTarget && (m[1] === 'body' || m[1] === 'caption')) {
      m[2] = text.slice(0, 240);
      updated = true;
    }
    return { ...slot, micro: m };
  });

  if (!updated && !isSubTarget) {
    next.textSlots = [
      { micro: ['top_left', 'heading', text.slice(0, 140), 'ui:sz=32 wt=800', 'icon:none'], mediaPick: 'none' },
      ...next.textSlots,
    ];
  }
  return next;
}
