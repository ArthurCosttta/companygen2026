export interface BriefSeedQuestion {
  id: string;
  screenNumber?: number;
  order: number;
  type:
    | 'single_choice_cards'
    | 'multi_select_chips'
    | 'short_text_input'
    | 'anchor_sku_picker'
    | 'metric_pair_input'
    | 'media_upload'
    | 'catalog_or_table_ingest'
    | 'service_price_matrix'
    | 'team_roster'
    | 'multi_chips';
  maxSelections?: number;
  required?: boolean;
  optional?: boolean;
  conditionalRule?: string;
  title: string;
  helperText?: string;
  placeholder?: string;
  recommendedDefault?: unknown;
  options?: Array<{ id: string; label: string; hint?: string; badge?: string }>;
  optionsFromCatalog?: boolean;
  fields?: Array<{ key: string; label: string; default?: string }>;
  rows?: Array<Record<string, unknown>>;
  mapsToTarget: string;
}

export function parseBrlToCents(raw: unknown): number | null;
export function evaluateCarouselCondition(
  rule: string,
  answers?: Record<string, unknown>,
  context?: { productsCount?: number; promotionsCount?: number },
): boolean;
export function buildThreeScreenCarouselSeed(opts?: {
  catalogDoc?: unknown;
  profile?: unknown;
}): {
  screens: Array<{
    screenNumber: number;
    id: string;
    title: string;
    subtitle?: string;
    questions: BriefSeedQuestion[];
  }>;
  context: { productsCount: number; promotionsCount: number };
};
export function filterVisibleCarouselQuestions(
  screens?: Array<Record<string, unknown>>,
  answers?: Record<string, unknown>,
  context?: { productsCount?: number; promotionsCount?: number },
): Array<Record<string, unknown>>;
export function normalizeCarouselAnswersToCg1(
  answers?: Record<string, unknown>,
  catalogProducts?: unknown[],
  customNotes?: Record<string, string>,
): {
  goals: string[];
  audiences: string[];
  anchorSkus: string[];
  activePromotionIds: string[];
  imagePolicy: 'on_click' | 'auto_hero';
  imageRightsConfirmed: boolean;
  channels: string[];
  pageInterests: string[];
  doNotInclude: string[];
  budgetBandCents: { minCents: number | null; maxCents: number | null };
  commerceMode: string;
  deliveryLeadTime: string;
  visualTone: string;
  locationHint: string;
  referenceNotes: string;
};
export function generateContextualBriefQuestions(opts?: {
  profile?: unknown;
  campaignTheme?: string;
  userPrompt?: string;
  pageGoal?: string;
}): {
  schemaVersion: string;
  detectedNiche: string;
  recommendedCampaignTheme: 'evergreen' | 'natal' | 'black_friday' | 'consultorio';
  contextSummaryPt: string;
  questions: Array<BriefSeedQuestion>;
};
