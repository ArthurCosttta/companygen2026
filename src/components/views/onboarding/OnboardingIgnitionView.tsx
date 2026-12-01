import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Check,
  ClipboardPaste,
  FileSpreadsheet,
  ImagePlus,
  Loader2,
  LogOut,
  Paperclip,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useToast } from '@/components/ui';
import { authenticatedFetch } from '@/services/supabase-client';
import { readImageFileAsDataUrl } from '@/components/views/storefront';
import type { BriefQuestionsJson, BriefQuestionItem } from '@/components/views/storefront/DynamicBriefQuestionsModal';
import { cn } from '@/lib/utils';
import { extractBrandPalette } from '@/utils/logoColorExtractor';
import {
  clearStoredDraft,
  readStoredDraft,
  useDraftAutoSave,
} from '@/hooks/useDraftAutoSave';
import {
  PreBuildPagesCartStep,
  type PreBuildRecommendedPage,
} from './PreBuildPagesCartStep';
import {
  isValidProductionPhone,
  type BusinessProfile,
  type CatalogProduct,
} from '@/schemas/profile.schema';
import {
  analyzeInstagramProfile,
  parseSpreadsheetReactive,
  type ReactiveSpreadsheetParseResult,
} from '@/services/profile-service';
import { formatBrazilPhoneDisplay } from './onboarding-helpers';
import { ReorderableTop5Cards } from './OnboardingMotionPrimitives';
import { buildPipelineBrief, selectedPipelineExtraIds } from './buildPipelineBrief';
import { uploadOnboardingCatalogPhoto } from './catalog-photo-upload';
import { classifyBusinessArchetype } from '../../../../shared/formula-ir/spreadsheet-intelligence.mjs';
import { recordTelemetryBreadcrumb, updateTelemetryAppContext } from '@/utils/crash-telemetry';
import {
  buildDefaultSeedProductsForStore,
  detectPixKeyType,
  extractInstagramHandle,
  IGNITION_NICHE_PRESETS,
  normalizeBrazilWhatsAppE164,
  type IgnitionNichePreset,
  type PixKeyType,
} from './onboarding-niche-presets';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const PIX_TYPE_LABELS: Record<PixKeyType, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  phone: 'Celular',
  random: 'Aleatória',
};

export type LayoutArchetypeId =
  | 'editorial_gigante'
  | 'lookbook_boutique'
  | 'clinica_agenda'
  | 'oferta_direta';

export interface IgnitionAddonsSelection {
  webCatalogPhotos: boolean;
  aiPhotoPack: boolean;
  dailySchedule: boolean;
  interactiveSimulator: boolean;
  whatsappFlows: boolean;
}

export interface IgnitionExtraPageItem {
  slug: string;
  title: string;
  description?: string;
  campaignTheme?: string;
  creditsCost: number;
}

export interface IgnitionSubmissionPayload {
  clientJobId: string;
  businessName: string;
  segment: string;
  description: string;
  address?: string;
  goalText?: string;
  storefrontPhotoUrl?: string;
  instagramHandle?: string;
  selectedNicheId?: IgnitionNichePreset['id'];
  primaryColor?: string;
  accentColor?: string;
  logoUrl?: string;
  whatsappDigits: string;
  whatsappDisplay: string;
  pixKey: string;
  pixKeyType?: PixKeyType | null;
  importedProducts: CatalogProduct[];
  sourceType: 'xlsx' | 'csv' | 'pdf' | 'images' | 'niche' | 'manual';
  nicheSearchQuery?: string;
  layoutArchetype?: LayoutArchetypeId;
  addons?: IgnitionAddonsSelection;
  extraPages?: IgnitionExtraPageItem[];
  briefAnswers?: Record<string, unknown>;
  questionsJson?: BriefQuestionsJson | null;
  estimatedCredits?: number;
  pipelineBrief?: ReturnType<typeof buildPipelineBrief>;
  pipelineExtraIds?: string[];
  pipelineInput?: Record<string, unknown>;
  marketingConcept?: {
    brandVoice: 'editorial_minimal' | 'warm_artisan' | 'bold_modern' | 'consultive_prestige';
    coreProductSku: string;
    buyerPersona: string;
    mainObjection: string;
    buyingTrigger: string;
    growthGoal: 'raise_ticket' | 'fast_pix_turnover' | 'lead_booking';
    heroLayout: 'hero_stage' | 'hero_centered' | 'hero_split';
    showcaseLayout: 'bento_spotlight' | 'coupled_media_grid' | 'sticky_lookbook';
    gridDensity: '2' | '3' | '4';
  };
}

export interface OnboardingIgnitionViewProps {
  profile: BusinessProfile;
  ownerId: string;
  userEmail?: string;
  creditBalance?: number;
  initialValues?: Partial<IgnitionSubmissionPayload> | null;
  onStartSynthesis: (payload: IgnitionSubmissionPayload) => Promise<void> | void;
  onLogout?: () => void;
  onOpenLogin?: () => void;
  onCancelToStore?: () => void;
}

interface ImportedCatalogState {
  label: string;
  sourceType: 'xlsx' | 'csv' | 'pdf' | 'images';
  products: CatalogProduct[];
}

const QUESTION_LOADING_MESSAGES = [
  'Lendo sua planilha e produtos reais...',
  'Identificando categorias, preços e diferenciais da loja...',
  'Preparando recomendações de telas e seções exclusivas...',
  'Preparando a configuração da sua loja...',
  'Quase pronto! Finalizando diagnóstico inicial da sua vitrine...',
];

function questionContextKey(input: unknown): string {
  const value = JSON.stringify(input);
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return `${value.length}:${(hash >>> 0).toString(16)}`;
}

const DEFAULT_PLANNED_SECTIONS = [
  { id: 'hero', title: 'Capa de Destaque da Loja', role: 'Apresenta sua proposta e botão de ação' },
  { id: 'diffs', title: 'Diferenciais & Garantias', role: 'Reforça confiança e atendimento no WhatsApp' },
  { id: 'categories', title: 'Portais de Categorias', role: 'Organiza seus produtos ou serviços por linha' },
  { id: 'catalog', title: 'Catálogo com Sacola Direta', role: 'Permite escolher itens e finalizar no Pix' },
  { id: 'faq', title: 'Dúvidas Frequentes', role: 'Responde prazos, entregas e trocas na hora' },
];

const DEFAULT_CART_EXTRA_PAGES: PreBuildRecommendedPage[] = [
  {
    slug: 'campanha_natal_presente',
    title: 'Campanha de Natal & Vale-Presente',
    description: 'Construtor de vale-presente com convite direto ao WhatsApp.',
    campaignTheme: 'natal',
    creditsCost: 3,
    selected: false,
  },
  {
    slug: 'combo_vip_upsell',
    title: 'Combo VIP Upsell',
    description: 'Comparativo entre compra avulsa e combo completo.',
    campaignTheme: 'evergreen',
    creditsCost: 3,
    selected: false,
  },
  {
    slug: 'oferta_entrada_downsell',
    title: 'Oferta de Entrada Downsell',
    description: 'Triagem rápida para começar com uma oferta acessível.',
    campaignTheme: 'evergreen',
    creditsCost: 3,
    selected: false,
  },
];

export function OnboardingIgnitionView({
  profile,
  ownerId,
  userEmail,
  creditBalance,
  initialValues,
  onStartSynthesis,
  onLogout,
  onOpenLogin,
  onCancelToStore,
}: OnboardingIgnitionViewProps) {
  const { showToast } = useToast();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const logoInputRef = React.useRef<HTMLInputElement>(null);
  const storefrontPhotoInputRef = React.useRef<HTMLInputElement>(null);

  const draftStorageKey = React.useMemo(
    () => `cg_ignition_wizard_draft_${ownerId || 'anon'}`,
    [ownerId],
  );
  const savedDraft = React.useMemo(
    () =>
      readStoredDraft<{
        storeInput?: string;
        businessDescription?: string;
        goalText?: string;
        storeAddress?: string;
        phoneInput?: string;
        pixKey?: string;
        segmentDetected?: string;
        step?: number;
        questionsJson?: BriefQuestionsJson | null;
        questionsContextKey?: string;
        briefAnswers?: Record<string, string | string[]>;
        briefCustomTextNotes?: Record<string, string>;
        confirmedCatalog?: CatalogProduct[] | null;
        catalogReviewItems?: CatalogProduct[];
        importedCatalog?: ImportedCatalogState | null;
        cartPages?: PreBuildRecommendedPage[];
        storefrontPhotoUrl?: string;
        brandColors?: { primaryColor?: string; accentColor?: string; logoUrl?: string };
      }>(draftStorageKey),
    [draftStorageKey],
  );
  const [hasDraftNotice, setHasDraftNotice] = React.useState<boolean>(() =>
    Boolean(savedDraft?.storeInput || savedDraft?.businessDescription),
  );

  // Primeira tela (inclui confirmação do catálogo) -> cinco perguntas -> telas extras.
  const [step, setStep] = React.useState<1 | 4 | 5>(() => {
    if (initialValues?.questionsJson) return 5;
    if (!savedDraft?.questionsJson) return 1;
    return savedDraft.step === 4 || savedDraft.step === 5 ? savedDraft.step : 1;
  });
  const [questionIndex, setQuestionIndex] = React.useState(0);
  const [loadingProgressPct, setLoadingProgressPct] = React.useState(8);
  const [loadingMessageIdx, setLoadingMessageIdx] = React.useState(0);
  const [briefCustomTextNotes, setBriefCustomTextNotes] = React.useState<Record<string, string>>(() => savedDraft?.briefCustomTextNotes || {});
  const [aiDrawerOpen, setAiDrawerOpen] = React.useState(false);
  const [aiDraftText, setAiDraftText] = React.useState('');
  const [aiAttachmentName, setAiAttachmentName] = React.useState('');
  const [aiAutofilling, setAiAutofilling] = React.useState(false);
  React.useEffect(() => {
    setAiDrawerOpen(false);
    setAiDraftText('');
    setAiAttachmentName('');
  }, [questionIndex]);
  const [understandingSummary, setUnderstandingSummary] = React.useState<Record<string, unknown> | null>(null);
  const [cartPages, setCartPages] = React.useState<PreBuildRecommendedPage[]>(() =>
    DEFAULT_CART_EXTRA_PAGES.map((page) => ({ ...page, selected: initialValues?.extraPages
      ? initialValues.extraPages.some((selected) => selected.slug === page.slug)
      : savedDraft?.cartPages?.find((saved) => saved.slug === page.slug)?.selected ?? page.selected })),
  );
  const includeAiArtPack = false;

  const [storeInput, setStoreInput] = React.useState<string>(() => {
    if (initialValues?.businessName) return initialValues.businessName;
    if (initialValues?.instagramHandle) return initialValues.instagramHandle;
    if (savedDraft?.storeInput) return savedDraft.storeInput;
    return profile.business?.name?.trim() || profile.brand?.instagram?.trim() || '';
  });
  const [businessDescription, setBusinessDescription] = React.useState<string>(
    () => initialValues?.description || savedDraft?.businessDescription || profile.business?.description?.trim() || '',
  );
  const [goalText, setGoalText] = React.useState<string>(
    () => initialValues?.goalText || savedDraft?.goalText || profile.business?.experienceGoal?.trim() || '',
  );
  const [storeAddress, setStoreAddress] = React.useState<string>(
    () => initialValues?.address || savedDraft?.storeAddress || profile.business?.address?.trim() || '',
  );
  const [storefrontPhotoUrl, setStorefrontPhotoUrl] = React.useState<string>(
    () => initialValues?.storefrontPhotoUrl || savedDraft?.storefrontPhotoUrl || profile.brand?.storefrontPhotoUrl || '',
  );
  const [brandColors, setBrandColors] = React.useState<{
    primaryColor?: string;
    accentColor?: string;
    logoUrl?: string;
  }>(() => ({
    primaryColor: initialValues?.primaryColor || savedDraft?.brandColors?.primaryColor || profile.brand?.primaryColor,
    accentColor: initialValues?.accentColor || savedDraft?.brandColors?.accentColor || profile.brand?.accentColor,
    logoUrl: initialValues?.logoUrl || savedDraft?.brandColors?.logoUrl || profile.brand?.logoUrl,
  }));
  const [instagramConnectedHandle, setInstagramConnectedHandle] = React.useState<string>(
    () => initialValues?.instagramHandle || profile.brand?.instagram || '',
  );
  const [selectedNicheId, setSelectedNicheId] = React.useState<IgnitionNichePreset['id'] | undefined>(
    initialValues?.selectedNicheId,
  );
  const [importedCatalog, setImportedCatalog] = React.useState<ImportedCatalogState | null>(() => {
    if (
      initialValues?.importedProducts?.length &&
      initialValues.sourceType &&
      initialValues.sourceType !== 'niche' &&
      initialValues.sourceType !== 'manual'
    ) {
      return {
        label: `${initialValues.importedProducts.length} produtos carregados`,
        sourceType: initialValues.sourceType,
        products: initialValues.importedProducts,
      };
    }
    if (savedDraft?.importedCatalog && (savedDraft.storeInput === initialValues?.businessName || !initialValues?.businessName)) {
      return savedDraft.importedCatalog;
    }
    const profileName = profile.business?.name?.trim() || '';
    const requestedName = initialValues?.businessName || savedDraft?.storeInput || profileName;
    if (profileName && requestedName === profileName && profile.catalog?.products?.length) {
      return { label: `${profile.catalog.products.length} itens do catálogo atual`, sourceType: 'xlsx', products: profile.catalog.products };
    }
    return null;
  });
  const [catalogReviewItems, setCatalogReviewItems] = React.useState<CatalogProduct[]>(() =>
    initialValues?.importedProducts?.length ? initialValues.importedProducts
      : savedDraft?.storeInput === (initialValues?.businessName || savedDraft?.storeInput)
        ? savedDraft?.catalogReviewItems || savedDraft?.confirmedCatalog || savedDraft?.importedCatalog?.products || []
        : []);
  const [confirmedCatalog, setConfirmedCatalog] = React.useState<CatalogProduct[] | null>(() => {
    if (initialValues?.importedProducts?.length) return initialValues.importedProducts;
    return savedDraft?.storeInput === (initialValues?.businessName || savedDraft?.storeInput)
      ? savedDraft?.confirmedCatalog || null : null;
  });
  const [newItemName, setNewItemName] = React.useState('');
  const [newItemPrice, setNewItemPrice] = React.useState('');
  const [catalogPhotoUploadingSku, setCatalogPhotoUploadingSku] = React.useState('');
  React.useEffect(() => {
    if (importedCatalog?.products?.length) setCatalogReviewItems(importedCatalog.products);
  }, [importedCatalog]);

  const [phoneInput, setPhoneInput] = React.useState<string>(() => {
    const raw =
      initialValues?.whatsappDigits ||
      savedDraft?.phoneInput ||
      profile.whatsapp?.displayPhone ||
      profile.whatsapp?.phoneE164 ||
      '';
    return raw ? formatBrazilPhoneDisplay(raw) : '';
  });
  const [pixKey, setPixKey] = React.useState<string>(
    () => initialValues?.pixKey ?? savedDraft?.pixKey ?? profile.payment?.pixKey ?? '',
  );

  const [parsingFile, setParsingFile] = React.useState(false);
  const [analyzingInstagram, setAnalyzingInstagram] = React.useState(false);
  const [loadingQuestions, setLoadingQuestions] = React.useState(false);
  const [questionsError, setQuestionsError] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [isDragOver, setIsDragOver] = React.useState(false);
  const [whatsappError, setWhatsappError] = React.useState('');
  const [spreadsheetAlert, setSpreadsheetAlert] = React.useState<{
    type: 'error' | 'info';
    title: string;
    detail: string;
  } | null>(null);

  const [briefQuestionsJson, setBriefQuestionsJson] = React.useState<BriefQuestionsJson | null>(() => initialValues?.questionsJson || savedDraft?.questionsJson || null);
  const [savedQuestionsContextKey, setSavedQuestionsContextKey] = React.useState(() => savedDraft?.questionsContextKey || '');
  const [briefAnswers, setBriefAnswers] = React.useState<Record<string, string | string[]>>(() =>
    Object.fromEntries(Object.entries(initialValues?.briefAnswers || savedDraft?.briefAnswers || {}).map(([key, value]) => [key, Array.isArray(value) ? value.map(String) : String(value ?? '')])),
  );
  const [segmentDetected, setSegmentDetected] = React.useState<string>(
    () => profile.business?.segment || '',
  );
  const [businessModel, setBusinessModel] = React.useState<'produtos' | 'servicos' | 'industria' | 'fornecedor'>(() => {
    const bm = String(profile.business?.businessModel || '').toLowerCase();
    if (bm === 'servicos' || bm === 'industria' || bm === 'fornecedor') return bm;
    return 'produtos';
  });

  const selectedPreset = React.useMemo(
    () => IGNITION_NICHE_PRESETS.find((p) => p.id === selectedNicheId),
    [selectedNicheId],
  );
  const detectedHandle = React.useMemo(() => extractInstagramHandle(storeInput), [storeInput]);
  const phoneE164 = React.useMemo(() => normalizeBrazilWhatsAppE164(phoneInput), [phoneInput]);
  const phoneIsValid = React.useMemo(() => isValidProductionPhone(phoneE164), [phoneE164]);
  const pixKeyType = React.useMemo(() => detectPixKeyType(pixKey), [pixKey]);

  // Evita reiniciar o debounce quando a tela renderiza sem mudar o rascunho.
  const draftToSave = React.useMemo(() => ({
      storeInput,
      businessDescription,
      goalText,
      storeAddress,
      phoneInput,
      pixKey,
      segmentDetected,
      step,
      questionsJson: briefQuestionsJson,
      questionsContextKey: savedQuestionsContextKey,
      briefAnswers,
      briefCustomTextNotes,
      confirmedCatalog,
      catalogReviewItems,
      importedCatalog,
      cartPages,
      storefrontPhotoUrl,
      brandColors,
    }), [storeInput, businessDescription, goalText, storeAddress, phoneInput, pixKey,
      segmentDetected, step, briefQuestionsJson, savedQuestionsContextKey, briefAnswers,
      briefCustomTextNotes, confirmedCatalog, catalogReviewItems, importedCatalog, cartPages,
      storefrontPhotoUrl, brandColors]);
  useDraftAutoSave(
    draftStorageKey,
    draftToSave,
    Boolean(storeInput.trim() || businessDescription.trim() || phoneInput.trim()),
  );

  // Barra de carregamento assintotica até 80% + mensagens rotativas enquanto analisa o catálogo
  React.useEffect(() => {
    updateTelemetryAppContext({ onboardingStep: `step_${step}`, segment: segmentDetected || selectedPreset?.segment || '' });
    recordTelemetryBreadcrumb('navigation', `Onboarding Passo ${step}`);
  }, [selectedPreset?.segment, segmentDetected, step]);

  React.useEffect(() => {
    if (!loadingQuestions) {
      setLoadingProgressPct(8);
      setLoadingMessageIdx(0);
      return;
    }
    setLoadingProgressPct(12);
    const barTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setLoadingProgressPct((prev) => {
        if (prev >= 80) return 80;
        const stepJump = prev < 45 ? 6 : prev < 68 ? 3 : 1;
        return Math.min(80, prev + stepJump);
      });
    }, 550);
    const msgTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setLoadingMessageIdx((i) => (i + 1) % QUESTION_LOADING_MESSAGES.length);
    }, 1850);
    return () => {
      window.clearInterval(barTimer);
      window.clearInterval(msgTimer);
    };
  }, [loadingQuestions]);

  // Suporte à IA Global preenchendo o onboarding ao vivo via evento customizado
  React.useEffect(() => {
    const onAiFill = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail || {};
      if (typeof detail.businessName === 'string' && detail.businessName.trim()) {
        setStoreInput(detail.businessName.trim());
      }
      if (typeof detail.description === 'string' && detail.description.trim()) {
        setBusinessDescription(detail.description.trim());
      }
      if (typeof detail.goalText === 'string' && detail.goalText.trim()) {
        setGoalText(detail.goalText.trim());
      }
      if (typeof detail.address === 'string' && detail.address.trim()) {
        setStoreAddress(detail.address.trim());
      }
      if (typeof detail.whatsapp === 'string' && detail.whatsapp.trim()) {
        setPhoneInput(formatBrazilPhoneDisplay(detail.whatsapp));
      }
      if (typeof detail.pixKey === 'string') {
        setPixKey(detail.pixKey.trim());
      }
      if (Array.isArray(detail.products) && detail.products.length > 0) {
        setConfirmedCatalog(null);
        setImportedCatalog({
          label: `${detail.products.length} itens adicionados pela IA`,
          sourceType: 'xlsx',
          products: detail.products as CatalogProduct[],
        });
      }
    };
    window.addEventListener('companygen:onboarding-fill', onAiFill);
    return () => window.removeEventListener('companygen:onboarding-fill', onAiFill);
  }, []);

  const handlePasteFromClipboard = async () => {
    try {
      const text = (await navigator.clipboard?.readText()) || '';
      const trimmed = text.trim();
      if (!trimmed) {
        showToast({ type: 'amber', message: 'Sua área de transferência está vazia.' });
        return;
      }
      setStoreInput(trimmed);
    } catch {
      showToast({ type: 'amber', message: 'Permita acesso à área de transferência ou cole direto.' });
    }
  };

  const handleAnalyzeInstagram = async () => {
    const handle = extractInstagramHandle(storeInput);
    if (!handle || analyzingInstagram) return;
    setAnalyzingInstagram(true);
    try {
      const res = await analyzeInstagramProfile(handle);
      setInstagramConnectedHandle(handle);
      if (res?.fullName && !storeInput.startsWith('@')) {
        setStoreInput(res.fullName);
      }
      if (res?.bio && !businessDescription.trim()) {
        setBusinessDescription(res.bio);
      }
      showToast({ type: 'success', message: `Perfil @${handle} conectado ao onboarding.` });
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível consultar esse @ do Instagram agora.',
      });
    } finally {
      setAnalyzingInstagram(false);
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    const oversized = files.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (oversized) {
      showToast({ type: 'error', message: `O arquivo "${oversized.name}" ultrapassa 25MB.` });
      return;
    }

    setParsingFile(true);
    setSpreadsheetAlert(null);
    try {
      const first = files[0];
      const ext = first.name.split('.').pop()?.toLowerCase() || '';
      if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'txt') {
        const guessedStore =
          storeInput.trim() ||
          first.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        let apiProducts: CatalogProduct[] | null = null;
        let apiImageCount = 0;
        let apiDetectedSegment = '';
        let apiModelUsed = '';
        try {
          const isText = ext === 'csv' || ext === 'txt';
          let payloadBody: Record<string, unknown> = {
            filename: first.name,
            storeName: guessedStore,
            businessModel: profile.business?.businessModel || 'produtos',
          };
          if (isText) {
            payloadBody.rawText = await first.text();
          } else {
            const ab = await first.arrayBuffer();
            const bytes = new Uint8Array(ab);
            let bin = '';
            for (let i = 0; i < bytes.length; i += 8192) {
              bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
            }
            payloadBody.base64Content = btoa(bin);
          }
          const aiRes = await authenticatedFetch('/api/ai/spreadsheet/transform-catalog', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payloadBody),
          });
          if (aiRes.ok) {
            const aiData = await aiRes.json().catch(() => null);
            if (aiData?.ok && Array.isArray(aiData.products) && aiData.products.length > 0) {
              apiProducts = aiData.products;
              apiImageCount =
                Number(aiData.imageStats?.embeddedImagesCount || 0) +
                Number(aiData.imageStats?.publicImageUrlsCount || 0);
              apiDetectedSegment = String(aiData.detectedSegment || '');
              apiModelUsed = String(aiData.modelUsed || '');
            }
          }
        } catch {
          // Fallback local transparente caso endpoint esteja indisponível
        }

        let normalized: CatalogProduct[] = [];
        let photoCount = apiImageCount;
        if (apiProducts && apiProducts.length > 0) {
          normalized = apiProducts.map((p) => ({
            ...p,
            active: true,
            approvedAsset: true,
          }));
        } else {
          const res: ReactiveSpreadsheetParseResult = await parseSpreadsheetReactive(first);
          if (!res.ok) {
            setSpreadsheetAlert({
              type: 'error',
              title: 'Planilha não reconhecida como catálogo',
              detail: res.error || 'Suba uma planilha com coluna de Nome e Preço dos itens.',
            });
            return;
          }
          normalized = res.products.map((p) => ({
            ...p,
            active: true,
            approvedAsset: true,
          }));
          photoCount = res.imageStats.embeddedImagesCount + res.imageStats.publicImageUrlsCount;
        }

        const nicheMeta = classifyBusinessArchetype({
          segment: apiDetectedSegment || '',
          storeName: guessedStore,
          products: normalized,
        });
        const detectedLabel =
          nicheMeta.archetype !== 'varejo_geral'
            ? nicheMeta.nicheLabel
            : apiDetectedSegment || nicheMeta.nicheLabel;
        if (detectedLabel) {
          setSegmentDetected(detectedLabel);
          setSelectedNicheId(undefined);
        }

        const topCats = Array.from(
          new Set(normalized.map((p) => String(p.category || '').trim()).filter((c) => c && c.toLowerCase() !== 'geral')),
        ).slice(0, 3);
        const topNames = normalized.slice(0, 2).map((p) => p.name).filter(Boolean);
        const prevProfileDesc = String(profile.business?.description || '').trim();
        if (!businessDescription.trim() || businessDescription.trim() === prevProfileDesc) {
          const storeTitle = guessedStore || storeInput.trim() || 'Nossa loja';
          const catsPart = topCats.length > 0 ? topCats.join(', ') : detectedLabel || 'nosso catálogo';
          const itemsPart = topNames.length > 0 ? ` com destaques como ${topNames.join(' e ')}` : '';
          setBusinessDescription(
            `${storeTitle} (${detectedLabel || 'Comércio Local'}): ${catsPart}${itemsPart}, com pedido organizado direto pelo WhatsApp.`,
          );
        }

        setConfirmedCatalog(null);
        setImportedCatalog({
          label: `${first.name} · ${normalized.length} ${normalized.length === 1 ? 'item' : 'itens'}`,
          sourceType: ext === 'csv' || ext === 'txt' ? 'csv' : 'xlsx',
          products: normalized,
        });
        setSpreadsheetAlert({
          type: 'info',
          title: `${normalized.length} itens importados${detectedLabel ? ` · ${detectedLabel}` : ''} (${photoCount} fotos na planilha)`,
          detail:
            apiModelUsed === 'ai-semantic-mapper'
              ? 'Colunas e categorias interpretadas pela inteligência semântica e convertidas para o formato do catálogo.'
              : photoCount > 0
                ? 'As fotos encontradas na planilha foram vinculadas. Itens sem foto exibirão ícones limpos da categoria.'
                : 'Itens sem foto exibirão ícones limpos da categoria na vitrine (você pode subir fotos reais em Minha Loja depois).',
        });
        if (!storeInput.trim() && guessedStore.length >= 2) {
          setStoreInput(guessedStore);
        }
        return;
      }

      if (files.every((f) => f.type.startsWith('image/'))) {
        if (catalogReviewItems.length > 0) {
          const matched = files.map((file) => ({
            file,
            product: catalogReviewItems.find((item) => item.sku.toLowerCase() === file.name.replace(/\.[^.]+$/, '').toLowerCase()),
          }));
          const unmatched = matched.filter(({ product }) => !product).map(({ file }) => file.name);
          if (unmatched.length > 0) {
            showToast({ type: 'error', message: `Foto sem SKU correspondente: ${unmatched.slice(0, 3).join(', ')}. Nomeie como BB-001.png, por exemplo.` });
            return;
          }
          const uploaded = new Map<string, string>();
          for (const { file, product } of matched) {
            if (!product) continue;
            setCatalogPhotoUploadingSku(product.sku);
            uploaded.set(product.sku, await uploadOnboardingCatalogPhoto({ file, ownerId, sku: product.sku }));
          }
          setCatalogReviewItems((previous) => previous.map((item) => uploaded.has(item.sku)
            ? { ...item, imageUrl: uploaded.get(item.sku) || '', approvedAsset: true }
            : item));
          setConfirmedCatalog(null);
          showToast({ type: 'success', message: `${uploaded.size} foto(s) associada(s) aos SKUs do catálogo.` });
          return;
        }
        const subset = files.slice(0, 10);
        const now = new Date().toISOString();
        const products: CatalogProduct[] = [];
        for (let i = 0; i < subset.length; i += 1) {
          const imgFile = subset[i];
          const dataUrl = await readImageFileAsDataUrl(imgFile);
          const title = imgFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || `Produto ${i + 1}`;
          products.push({
            id: `img_prod_${i + 1}_${Date.now().toString(36)}`,
            sku: `FOTO-${String(i + 1).padStart(3, '0')}`,
            name: title.slice(0, 60),
            category: selectedPreset?.segment || 'Catálogo',
            description: `${title} disponível pelo WhatsApp.`,
            priceCents: 9990,
            variation: 'Padrão',
            stock: 10,
            stockQty: 10,
            trackStock: true,
            lowStockThreshold: 3,
            autoPausedOutOfStock: false,
            imageFocalPoint: { x: 50, y: 50 },
            imageLowRes: false,
            active: true,
            imageUrl: dataUrl,
            approvedAsset: true,
            itemType: 'produto_fisico',
            updatedAt: now,
          });
        }
        setConfirmedCatalog(null);
        setImportedCatalog({
          label: `${products.length} fotos reais carregadas`,
          sourceType: 'images',
          products,
        });
        return;
      }

      showToast({ type: 'error', message: 'Use planilha (.xlsx / .csv) ou fotos reais.' });
    } catch (err) {
      showToast({ type: 'error', message: err instanceof Error ? err.message : 'Erro ao ler arquivo.' });
    } finally {
      setParsingFile(false);
      setCatalogPhotoUploadingSku('');
    }
  };

  const handleCatalogItemPhoto = async (file: File, sku: string) => {
    setCatalogPhotoUploadingSku(sku);
    try {
      const imageUrl = await uploadOnboardingCatalogPhoto({ file, ownerId, sku });
      setCatalogReviewItems((previous) => previous.map((item) => item.sku === sku
        ? { ...item, imageUrl, approvedAsset: true }
        : item));
      setConfirmedCatalog(null);
      showToast({ type: 'success', message: `Foto vinculada ao SKU ${sku}.` });
    } catch (error) {
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Não foi possível carregar a foto.' });
    } finally {
      setCatalogPhotoUploadingSku('');
    }
  };

  const handleLogoUpload = async (file: File) => {
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      const extracted = await extractBrandPalette(dataUrl).catch(() => null);
      setBrandColors({
        logoUrl: dataUrl,
        primaryColor: extracted?.primaryHex || '#09090B',
        accentColor: extracted?.accentHex || '#2563EB',
      });
      showToast({ type: 'success', message: 'Logo carregada!' });
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível ler essa imagem de logo.',
      });
    }
  };

  const handleStorefrontPhotoUpload = async (file: File) => {
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      setStorefrontPhotoUrl(dataUrl);
      showToast({ type: 'success', message: 'Foto da frente da loja adicionada!' });
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível carregar a foto da loja.',
      });
    }
  };

  const handleSelectNiche = (preset: IgnitionNichePreset) => {
    if (selectedNicheId === preset.id) {
      setSelectedNicheId(undefined);
      return;
    }
    setSelectedNicheId(preset.id);
    if (!storeInput.trim()) setStoreInput(preset.defaultBusinessName);
    if (!businessDescription.trim()) setBusinessDescription(preset.description);
    setSegmentDetected(preset.segment);
  };

  const buildCurrentProductsList = (cleanName: string): CatalogProduct[] => {
    if (confirmedCatalog) return confirmedCatalog;
    if (importedCatalog?.products?.length) return importedCatalog.products;
    const lines = businessDescription.split(/[\n;]+/).map((line) => line.trim()).filter((line) => /(?:R\$\s*)?\d{1,5}[.,]\d{2}\b|\|/.test(line)).slice(0, 30);
    const template = buildDefaultSeedProductsForStore(cleanName)[0];
    if (lines.length > 0 && template) {
      return lines.map((line, idx) => {
        const price = line.match(/(?:R\$\s*)?(\d{1,5}(?:[.,]\d{2}))\b/);
        const name = (line.includes('|') ? line.split('|')[0] : line.replace(/\s*[-–:]?\s*(?:R\$\s*)?\d{1,5}[.,]\d{2}\b.*$/, '')).trim() || line;
        return {
          ...template,
          id: `brief-${idx + 1}`,
          sku: `BRIEF-${idx + 1}`,
          name: name.slice(0, 120),
          category: segmentDetected || (businessModel === 'servicos' ? 'Serviços' : 'Catálogo'),
          description: line,
          priceCents: price ? Math.round(Number(price[1].replace(',', '.')) * 100) : 0,
          itemType: businessModel === 'servicos' ? 'servico_agendado' : 'produto_fisico',
          imageUrl: '',
          approvedAsset: false,
        };
      });
    }
    return [];
  };

  const fetchPersonalizedFiveQuestions = async (confirmedProducts?: CatalogProduct[]) => {
    const cleanName = storeInput.trim().replace(/^@/, '');
    const products = confirmedProducts || buildCurrentProductsList(cleanName);
    const inferredArchetype = classifyBusinessArchetype({
      segment: segmentDetected || selectedPreset?.segment || '',
      storeName: cleanName,
      products,
    });
    const defaultModelSegment =
      businessModel === 'servicos'
        ? 'Prestação de Serviços'
        : businessModel === 'industria'
          ? 'Indústria / Fabricação'
          : businessModel === 'fornecedor'
            ? 'Fornecedor / Atacado'
            : 'Comércio Local';
    const resolvedSegmentForBrief =
      inferredArchetype.archetype !== 'varejo_geral'
        ? inferredArchetype.nicheLabel
        : segmentDetected || selectedPreset?.segment || defaultModelSegment;
    const contextKey = questionContextKey({
      name: cleanName,
      description: businessDescription.trim(),
      goal: goalText.trim(),
      address: storeAddress.trim(),
      businessModel,
      segment: resolvedSegmentForBrief,
      hasStorefrontPhoto: Boolean(storefrontPhotoUrl),
      products: products.map((product) => [product.sku, product.name, product.category, product.description, product.priceCents, product.imageUrl?.length || 0]),
    });
    if (briefQuestionsJson?.questions?.length === 5 && savedQuestionsContextKey === contextKey) {
      setQuestionsError('');
      setStep(4);
      return;
    }
    setSegmentDetected(resolvedSegmentForBrief);
    void import('./OnboardingSynthesisStage').catch(() => null);
    setLoadingQuestions(true);
    setQuestionsError('');
    setStep(4);
    try {
      const compactProductsForBrief = products.slice(0, 15).map((p) => ({
        ...p,
        imageUrl: p.imageUrl && p.imageUrl.startsWith('data:') ? '' : p.imageUrl,
      }));
      const briefPayloadBody = JSON.stringify({
        useGlm: true,
        businessModel,
        storeAddress: storeAddress.trim(),
        hasStorefrontPhoto: Boolean(storefrontPhotoUrl),
        productsText: [businessDescription.trim(), ...compactProductsForBrief.map((p) => `${p.sku || ''} | ${p.name} | ${p.category} | ${p.description || ''} | ${p.priceCents ? `R$ ${(p.priceCents / 100).toFixed(2)}` : 'preço sob consulta'}`)].filter(Boolean).join('\n').slice(0, 8000),
        businessGoal: goalText.trim(),
        userPrompt: `${businessDescription.trim()} ${goalText.trim()}`.trim() || cleanName,
        profile: {
          ...profile,
          business: {
            ...(profile.business || {}),
            name: cleanName,
            businessModel,
            segment: resolvedSegmentForBrief,
            description: businessDescription.trim(),
            address: storeAddress.trim(),
            experienceGoal: goalText.trim(),
          },
          brand: {
            ...(profile.brand || {}),
            storefrontPhotoUrl: '',
          },
          catalog: { products: compactProductsForBrief },
        },
      });
      const postAnalyzeBrief = () =>
        authenticatedFetch('/api/store-molde/analyze-brief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: briefPayloadBody,
        });
      let res: Response;
      try {
        res = await postAnalyzeBrief();
      } catch {
        await new Promise((r) => setTimeout(r, 1200));
        res = await postAnalyzeBrief();
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || data?.questionsJson?.questions?.length !== 5) {
        throw new Error(
          String(
            data?.message ||
              data?.error ||
              'Não conseguimos avançar agora. Tente novamente em instantes.',
          ),
        );
      }
      const qJson = data.questionsJson as BriefQuestionsJson;
      if (inferredArchetype.archetype !== 'varejo_geral') {
        // Classificação determinística baseada no catálogo real (ex.: Farmácia/Dipirona) sempre prevalece sobre suposição textual
        setSegmentDetected(inferredArchetype.nicheLabel);
      } else if (qJson.detectedNiche && qJson.detectedNiche.trim()) {
        setSegmentDetected(qJson.detectedNiche.trim());
      }
      const defaults: Record<string, string | string[]> = {};
      for (const q of qJson.questions) {
        if (q.type === 'multi_select_chips' || q.type === 'multi_chips') {
          defaults[q.id] = q.options?.[0]?.label ? [q.options[0].label] : [];
        } else if (q.type === 'single_choice_cards') {
          const recStr = typeof q.recommendedDefault === 'string' ? q.recommendedDefault : '';
          defaults[q.id] = q.options?.find((opt) => opt.id === recStr || opt.label === recStr)?.label || q.options?.[0]?.label || recStr;
        } else if (q.type === 'catalog_or_table_ingest' || q.type === 'service_price_matrix') {
          defaults[q.id] = products.map((p) => `${p.name} | ${p.priceCents ? `R$ ${(p.priceCents / 100).toFixed(2).replace('.', ',')}` : 'sob consulta'}${p.prazoOuDuracao ? ` | ${p.prazoOuDuracao}` : ''}`).join('\n');
        } else {
          defaults[q.id] = typeof q.recommendedDefault === 'string' ? q.recommendedDefault : '';
        }
      }
      setBriefQuestionsJson(qJson);
      setSavedQuestionsContextKey(contextKey);
      setBriefAnswers(defaults);
      setQuestionIndex(0);
      if (data.understandingSummary && typeof data.understandingSummary === 'object') {
        setUnderstandingSummary(data.understandingSummary as Record<string, unknown>);
        const apiExtra = (data.understandingSummary as { recommendedExtraPages?: PreBuildRecommendedPage[] })
          .recommendedExtraPages;
        if (Array.isArray(apiExtra) && apiExtra.length > 0) {
          setCartPages(DEFAULT_CART_EXTRA_PAGES.map((pg) => ({ ...pg, selected: Boolean(apiExtra.find((other) => other.slug === pg.slug)?.selected) })));
        }
      }
    } catch (err) {
      setQuestionsError(
        err instanceof Error
          ? err.message
          : 'Erro ao preparar suas perguntas personalizadas. Tente novamente (0 cr).',
      );
    } finally {
      setLoadingQuestions(false);
    }
  };

  const handleFinalizeWithAnswers = async () => {
    if (submitting) return;
    if (!phoneIsValid) {
      setWhatsappError('Informe um WhatsApp real com DDD antes de gerar a loja.');
      return;
    }
    const cleanName = storeInput.trim().replace(/^@/, '');
    const products = buildCurrentProductsList(cleanName);
    if (!products.some((product) => product.active !== false && product.name.trim())) {
      setCatalogReviewItems([]);
      setStep(1);
      showToast({ type: 'error', message: 'O catálogo confirmado não está disponível. Volte e adicione os itens desta loja antes de gerar.' });
      return;
    }
    if (products.length >= 2) {
      const businessKind = classifyBusinessArchetype({ segment: segmentDetected || selectedPreset?.segment || '', storeName: cleanName, products: [] }).archetype;
      const productKinds = products.map((product) => classifyBusinessArchetype({ segment: '', storeName: '', products: [product] }).archetype);
      if (businessKind !== 'varejo_geral' && productKinds[0] !== 'varejo_geral' && productKinds[0] !== businessKind && productKinds.every((kind) => kind === productKinds[0])) {
        setCatalogReviewItems(products);
        setStep(1);
        showToast({ type: 'error', message: 'Este catálogo parece ser de outro negócio. Remova os itens antigos e confirme os produtos desta loja.' });
        return;
      }
    }
    setSubmitting(true);
    try {
      const normalizedAnswers: Record<string, string> = {};
      for (const q of briefQuestionsJson?.questions || []) {
        const val = briefAnswers[q.id];
        const baseAns = Array.isArray(val) ? val.join(', ') : String(val || '');
        const customNote = String(briefCustomTextNotes[q.id] || '').trim();
        const combined = customNote && !baseAns.includes(customNote)
          ? baseAns
            ? `${baseAns} · Nota do lojista: ${customNote}`
            : customNote
          : baseAns;
        normalizedAnswers[q.id] =
          combined.trim() ||
          String(q.options?.[0]?.label || goalText.trim() || businessDescription.trim() || cleanName);
      }
      const chosenExtraPages: IgnitionExtraPageItem[] = cartPages
        .filter((pg) => pg.selected)
        .map((pg) => ({
          slug: pg.slug,
          title: pg.title,
          description: pg.description,
          campaignTheme: pg.campaignTheme || 'evergreen',
          creditsCost: pg.creditsCost,
        }));
      const totalEstimated =
        10 +
        chosenExtraPages.reduce((s, p) => s + Number(p.creditsCost || 0), 0) +
        (includeAiArtPack ? 5 : 0);
      const segment = briefQuestionsJson?.detectedNiche || segmentDetected || selectedPreset?.segment || 'Comércio Local';
      const description = businessDescription.trim() || `${cleanName} — atendimento direto pelo WhatsApp.`;
      const understandingInput = {
        primeiraTela: { businessModel, nome: cleanName, segmento: segment, descricao: description, objetivo: goalText.trim(), endereco: storeAddress.trim(), whatsapp: phoneE164, pixKey: pixKey.trim(), instagram: instagramConnectedHandle || detectedHandle || '', heroPhotoUrl: storefrontPhotoUrl || null, logoUrl: brandColors.logoUrl || profile.brand?.logoUrl || null },
        catalogoConfirmado: products.filter((p) => p.active !== false).map((p) => ({ sku: p.sku, nome: p.name, categoria: p.category, descricao: p.description, especificacoes: p.itensInclusosKit || [], precoCentavos: p.priceCents > 0 ? p.priceCents : null, unidadeVenda: p.prazoOuDuracao || p.variation || 'unidade', estoque: p.trackStock ? p.stock : null, variacoes: [p.variation || 'Padrão'], fotoRealUrl: p.imageUrl || null })),
        perguntasERespostas: (briefQuestionsJson?.questions || []).map((q) => ({ id: q.id, type: q.type, title: q.title, answer: normalizedAnswers[q.id] || '' })),
        telasEscolhidas: [{ id: 'vitrine', titulo: 'Vitrine Principal', objetivo: goalText.trim() || 'Apresentar o negócio' }, ...chosenExtraPages.map((pg) => ({ id: pg.slug, titulo: pg.title, objetivo: pg.description || '' }))],
      };
      const buildKey = `cg_build_job_${ownerId || 'anon'}`;
      const buildPayload = JSON.stringify({ input: understandingInput, questionsJson: briefQuestionsJson, extraIds: selectedPipelineExtraIds(chosenExtraPages) });
      const buildFingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(buildPayload))))
        .map((byte) => byte.toString(16).padStart(2, '0')).join('');
      let previousBuild: { fingerprint?: string; clientJobId?: string } | null = null;
      try { previousBuild = JSON.parse(localStorage.getItem(buildKey) || 'null'); } catch {}
      const clientJobId = previousBuild?.fingerprint === buildFingerprint && previousBuild.clientJobId
        ? previousBuild.clientJobId : `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      try { localStorage.setItem(buildKey, JSON.stringify({ fingerprint: buildFingerprint, clientJobId })); } catch {}
      const pipelineBrief = buildPipelineBrief({
        businessName: cleanName, segment, description, address: storeAddress.trim(), goalText: goalText.trim(),
        whatsapp: phoneE164, instagram: instagramConnectedHandle || detectedHandle || '', pixKey: pixKey.trim(),
        storefrontPhotoUrl, logoUrl: brandColors.logoUrl || profile.brand?.logoUrl || '', businessModel,
        products, answers: normalizedAnswers, questionsJson: briefQuestionsJson, extraPages: chosenExtraPages,
      });

      await onStartSynthesis({
        clientJobId,
        businessName: cleanName,
        segment,
        description,
        address: storeAddress.trim(),
        goalText: goalText.trim(),
        storefrontPhotoUrl,
        instagramHandle: instagramConnectedHandle || detectedHandle || undefined,
        selectedNicheId: selectedPreset?.id,
        primaryColor: brandColors.primaryColor || selectedPreset?.primaryColor || '#09090B',
        accentColor: brandColors.accentColor || selectedPreset?.accentColor || '#2563EB',
        logoUrl: brandColors.logoUrl || profile.brand?.logoUrl || '',
        whatsappDigits: phoneE164,
        whatsappDisplay: formatBrazilPhoneDisplay(phoneE164),
        pixKey: pixKey.trim(),
        pixKeyType,
        importedProducts: products,
        sourceType: importedCatalog ? importedCatalog.sourceType : selectedPreset ? 'niche' : 'manual',
        nicheSearchQuery: selectedPreset?.searchQuery || cleanName,
        layoutArchetype: 'editorial_gigante',
        addons: {
          webCatalogPhotos: false,
          aiPhotoPack: includeAiArtPack,
          dailySchedule: true,
          interactiveSimulator: false,
          whatsappFlows: true,
        },
        extraPages: chosenExtraPages,
        briefAnswers: normalizedAnswers,
        questionsJson: briefQuestionsJson,
        estimatedCredits: totalEstimated,
        pipelineBrief,
        pipelineExtraIds: selectedPipelineExtraIds(chosenExtraPages),
        pipelineInput: understandingInput,
      });
    } catch (err) {
      showToast({ type: 'error', message: err instanceof Error ? err.message : 'Não foi possível preparar o entendimento do negócio.' });
    } finally {
      setSubmitting(false);
    }
  };

  const questionsList: BriefQuestionItem[] = briefQuestionsJson?.questions || [];
  const currentQ = questionsList[questionIndex];
  const exitAction = onLogout || onOpenLogin;
  const summaryProducts = step === 5
    ? buildCurrentProductsList(storeInput.trim().replace(/^@/, '')).filter((product) => product.active !== false)
    : [];
  const summaryCategories = [...new Set(summaryProducts.map((product) => String(product.category || '').trim()).filter(Boolean))];
  const summaryPrices = summaryProducts.map((product) => Number(product.priceCents || 0)).filter((price) => price > 0).sort((a, b) => a - b);
  const summaryPriceRange = summaryPrices.length
    ? `${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(summaryPrices[0] / 100)} a ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(summaryPrices[summaryPrices.length - 1] / 100)}`
    : 'Sob consulta';

  return (
    <div
      data-testid="ignition-stage"
      className="min-h-dvh w-full overflow-y-auto bg-[#F8FAFC] text-[#09090B]"
    >
      {/* Topo Minimalista com saída/desconexão garantida */}
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-6">
        <div className="flex items-center gap-2.5">
          <img
            src="/brand/simbolo-colorido.webp"
            alt="CompanyGen"
            className="size-7 rounded-lg object-contain"
          />
          <span className="text-[15px] font-bold tracking-tight text-[#09090B]">CompanyGen</span>
          {userEmail ? (
            <span className="hidden text-[12px] text-[#64748B] sm:inline">· {userEmail}</span>
          ) : null}
        </div>

        <div className="flex items-center gap-3">
          {onCancelToStore ? (
            <button
              type="button"
              data-testid="ignition-back-to-store-btn"
              onClick={onCancelToStore}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12.5px] font-semibold text-[#09090B] hover:bg-[#F1F5F9]"
            >
              <span>Voltar para Minha Loja</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}

          {exitAction ? (
            <button
              type="button"
              data-testid="ignition-logout-btn"
              onClick={exitAction}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12.5px] font-semibold text-[#475569] transition-colors hover:border-[#09090B]/25 hover:text-[#09090B]"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>Sair / Desconectar conta</span>
            </button>
          ) : null}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[640px] flex-col px-5 pt-6 pb-20 sm:px-6 sm:pt-10">
        {/* Cabeçalho Editorial Minimalista */}
        <div className="mb-6 flex items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#64748B]">
              {step < 4
                ? 'Configuração inicial · confirme seu catálogo'
                : step === 4
                  ? `Etapa ${Math.min(questionIndex + 1, Math.max(1, questionsList.length))} de ${Math.max(5, questionsList.length)} · Sobre sua loja`
                  : 'Resumo & Carrinho de Telas antes de criar'}
            </p>
            <h1 className="mt-1 font-serif text-[34px] font-extrabold leading-[0.98] tracking-[-0.03em] text-[#09090B] sm:text-[42px]">
              {step === 1 && 'Nome e Planilha da Loja'}
              {step === 4 && 'Personalização Inteligente'}
              {step === 5 && 'Telas & Plano de Criação'}
            </h1>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-1.5" aria-label="Progresso do cadastro">
              {[1, 4, 5].map((idx) => (
                <span
                  key={idx}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-300',
                    step === idx ? 'w-7 bg-[#09090B]' : step > idx ? 'w-3 bg-[#10B981]' : 'w-3 bg-[#E2E8F0]',
                  )}
                />
              ))}
            </div>
            {hasDraftNotice && step === 1 ? (
              <button
                type="button"
                data-testid="ignition-clear-draft-btn"
                onClick={() => {
                  clearStoredDraft(draftStorageKey);
                  setHasDraftNotice(false);
                  showToast({ type: 'success', message: 'Rascunho automático limpo.' });
                }}
                className="text-[11px] font-semibold text-[#64748B] underline-offset-2 hover:text-[#09090B] hover:underline"
              >
                Rascunho recuperado · limpar
              </button>
            ) : null}
          </div>
        </div>

        {/* Inputs ocultos */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".xlsx,.xls,.csv,image/*"
          data-testid="ignition-file-input"
          className="sr-only"
          onChange={(e) => {
            if (e.target.files) void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          data-testid="ignition-logo-input"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleLogoUpload(f);
            e.target.value = '';
          }}
        />
        <input
          ref={storefrontPhotoInputRef}
          type="file"
          accept="image/*"
          data-testid="ignition-storefront-photo-input"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleStorefrontPhotoUpload(f);
            e.target.value = '';
          }}
        />

        <AnimatePresence mode="wait">
          {/* PASSO 1: NOME DA LOJA + SUBIR PLANILHA + LOGO */}
          {step === 1 ? (
            <motion.section
              key="step-1"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="space-y-5 rounded-[18px] border border-[#E2E8F0] bg-white p-6 shadow-xs"
            >
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-[#09090B]">
                    Tipo de negócio
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {[
                      { id: 'produtos', label: 'Comércio' },
                      { id: 'servicos', label: 'Serviço' },
                      { id: 'industria', label: 'Indústria' },
                      { id: 'fornecedor', label: 'Fornecedor' },
                    ].map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        data-testid={`ignition-bm-${bm.id}`}
                        onClick={() => setBusinessModel(bm.id as 'produtos' | 'servicos' | 'industria' | 'fornecedor')}
                        className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                          businessModel === bm.id
                            ? 'border-[#09090B] bg-[#09090B] text-white'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]'
                        }`}
                      >
                        {bm.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-[#09090B]">
                    Nome da empresa, escritório ou @ do Instagram
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      data-testid="ignition-store-input"
                      value={storeInput}
                      onChange={(e) => setStoreInput(e.target.value)}
                      placeholder="Ex: Silva & Mendes Advocacia ou @sualoja"
                      className="h-12 w-full rounded-[12px] border border-[#E2E8F0] bg-white pl-3.5 pr-28 text-[14px] font-medium text-[#09090B] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
                    />
                    <div className="absolute inset-y-0 right-2 flex items-center">
                      {!storeInput.trim() ? (
                        <button
                          type="button"
                          data-testid="ignition-paste-btn"
                          onClick={() => void handlePasteFromClipboard()}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-semibold text-[#475569] hover:text-[#09090B]"
                        >
                          <ClipboardPaste className="size-3.5" aria-hidden="true" />
                          <span>Colar</span>
                        </button>
                      ) : detectedHandle ? (
                        <button
                          type="button"
                          data-testid="ignition-instagram-fetch-btn"
                          disabled={analyzingInstagram}
                          onClick={() => void handleAnalyzeInstagram()}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-semibold text-[#09090B] hover:bg-[#F1F5F9]"
                        >
                          {analyzingInstagram ? <Loader2 className="size-3.5 animate-spin" /> : <AtSign className="size-3.5" />}
                          <span>Puxar @</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#09090B]">
                    O que você oferece (produtos, serviços ou áreas de atuação)
                  </label>
                  <textarea
                    rows={2}
                    data-testid="ignition-description-input"
                    value={businessDescription}
                    onChange={(e) => setBusinessDescription(e.target.value)}
                    placeholder={
                      businessModel === 'servicos'
                        ? 'Ex: Escritório de Advocacia Trabalhista e Família, consulta inicial, cálculo de rescisão...'
                        : 'Ex: Capinhas MagSafe, películas 3D, caixas de som, brinquedos...'
                    }
                    className="w-full rounded-[12px] border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs text-[#09090B] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              </div>

              {/* Botão explícito de Subir Planilha */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#09090B]">
                    Planilha de produtos (.xlsx ou .csv)
                  </label>
                  <button
                    type="button"
                    data-testid="ignition-upload-spreadsheet-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB] hover:underline"
                  >
                    <Upload className="size-3.5" aria-hidden="true" />
                    <span>Subir planilha</span>
                  </button>
                </div>

                {importedCatalog ? (
                  <div
                    data-testid="ignition-dropzone-loaded"
                    className="flex items-center justify-between gap-3 rounded-[12px] border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileSpreadsheet className="size-4 shrink-0 text-[#09090B]" aria-hidden="true" />
                      <span className="truncate text-[13px] font-semibold text-[#09090B]">
                        {importedCatalog.label}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        Trocar
                      </button>
                      <button
                        type="button"
                        data-testid="ignition-dropzone-clear"
                        onClick={() => {
                          setImportedCatalog(null);
                          setConfirmedCatalog(null);
                          setCatalogReviewItems([]);
                          setSpreadsheetAlert(null);
                        }}
                        aria-label="Remover planilha"
                        className="inline-flex size-7 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#E2E8F0]"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="ignition-dropzone"
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragOver(true);
                    }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragOver(false);
                      if (e.dataTransfer?.files?.length) void handleFilesSelected(e.dataTransfer.files);
                    }}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[12px] border border-dashed px-4 py-4 text-left transition-colors',
                      isDragOver
                        ? 'border-[#2563EB] bg-[#EFF6FF]'
                        : 'border-[#CBD5E1] bg-white hover:border-[#09090B]/40 hover:bg-[#F8FAFC]',
                    )}
                  >
                    {parsingFile ? (
                      <Loader2 className="size-4 shrink-0 animate-spin text-[#09090B]" aria-hidden="true" />
                    ) : (
                      <FileSpreadsheet className="size-4 shrink-0 text-[#475569]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#09090B]">
                        {parsingFile ? 'Lendo planilha...' : 'Subir planilha (.xlsx, .csv) ou fotos reais'}
                      </p>
                      <p className="text-[12px] text-[#64748B]">
                        As perguntas da IA serão geradas diretamente sobre esses produtos.
                      </p>
                    </div>
                  </button>
                )}

                {spreadsheetAlert ? (
                  <p
                    className={cn(
                      'mt-2 rounded-lg border px-3 py-2 text-xs',
                      spreadsheetAlert.type === 'error'
                        ? 'border-red-200 bg-red-50 text-red-900'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
                    )}
                  >
                    <strong className="text-[#09090B]">{spreadsheetAlert.title}:</strong> {spreadsheetAlert.detail}
                  </p>
                ) : null}
              </div>

              {/* Logo opcional minimalista */}
              <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  {brandColors.logoUrl ? (
                    <img src={brandColors.logoUrl} alt="Logo" className="size-8 rounded-lg border border-[#E2E8F0] object-cover" />
                  ) : (
                    <ImagePlus className="size-4 text-[#475569]" aria-hidden="true" />
                  )}
                  <span className="text-xs font-medium text-[#475569]">
                    {brandColors.logoUrl ? 'Logo carregada' : 'Logo da marca (opcional)'}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="ignition-upload-logo-btn"
                  onClick={() => logoInputRef.current?.click()}
                  className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#09090B] hover:bg-[#F1F5F9]"
                >
                  {brandColors.logoUrl ? 'Trocar' : 'Enviar Logo'}
                </button>
              </div>

            </motion.section>
          ) : null}

          {step === 1 ? (
            <motion.section key="catalog-review" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} className="space-y-4 rounded-[18px] border border-[#E2E8F0] bg-white p-6">
              <h2 className="text-xl font-bold">Seu catálogo nesta primeira tela</h2>
              <p className="text-sm text-[#64748B]">Revise os itens da sua loja. Ajuste nomes, preços ou adicione fotos se quiser.</p>
              {catalogReviewItems.length > 0 ? (
                <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#334155] hover:bg-[#EFF6FF]">
                  Enviar fotos com nome do SKU (ex.: BB-001.png)
                </button>
              ) : null}
              {catalogReviewItems.length > 1 ? (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#475569]">Ordene até 5 itens em destaque na capa</p>
                  <ReorderableTop5Cards
                    items={catalogReviewItems.slice(0, 5).map((item) => ({ sku: item.id, name: item.name, category: item.category, priceCents: item.priceCents }))}
                    onReorder={(ordered) => setCatalogReviewItems((previous) => {
                      const top = previous.slice(0, 5);
                      const ranked = ordered.map((item) => top.find((candidate) => candidate.id === item.sku)).filter((item): item is CatalogProduct => Boolean(item));
                      return ranked.length === top.length ? [...ranked, ...previous.slice(5)] : previous;
                    })}
                  />
                </div>
              ) : null}
              {catalogReviewItems.map((item, idx) => (
                <div key={item.id || idx} className="space-y-2 rounded-xl border border-[#E2E8F0] p-3">
                  <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto]">
                    <input aria-label={`Nome do item ${idx + 1}`} value={item.name} onChange={(e) => setCatalogReviewItems((prev) => prev.map((p, i) => i === idx ? { ...p, name: e.target.value } : p))} className="min-w-0 rounded-lg border px-2 py-1" />
                    <input aria-label={`Preço do item ${idx + 1} em reais`} inputMode="decimal" value={item.priceCents > 0 ? (item.priceCents / 100).toFixed(2).replace('.', ',') : ''} onChange={(e) => { const cents = Math.round(Number(e.target.value.replace(',', '.')) * 100); setCatalogReviewItems((prev) => prev.map((p, i) => i === idx ? { ...p, priceCents: Number.isFinite(cents) ? cents : 0 } : p)); }} placeholder="Sob consulta" className="min-w-0 rounded-lg border px-2 py-1" />
                    <button type="button" onClick={() => { setConfirmedCatalog(null); setCatalogReviewItems((prev) => prev.filter((_, i) => i !== idx)); }} className="text-xs font-semibold text-red-700">Remover</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                    {item.imageUrl ? <img src={item.imageUrl} alt={`Foto do SKU ${item.sku}`} className="size-12 rounded-lg border border-[#E2E8F0] object-cover" /> : <span className="flex size-12 items-center justify-center rounded-lg border border-dashed border-[#CBD5E1]"><ImagePlus className="size-4" aria-hidden="true" /></span>}
                    <span className="font-mono">{item.sku}</span>
                    <label className="cursor-pointer rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-semibold text-[#09090B] hover:bg-[#F8FAFC]">
                      {catalogPhotoUploadingSku === item.sku ? 'Salvando foto…' : item.imageUrl ? 'Trocar foto' : 'Adicionar foto'}
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={`Foto do SKU ${item.sku}`} data-testid={`catalog-photo-${item.sku}`} className="sr-only" disabled={Boolean(catalogPhotoUploadingSku)} onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleCatalogItemPhoto(file, item.sku); event.target.value = ''; }} />
                    </label>
                    <span>{item.category}{item.variation && item.variation !== 'Padrão' ? ` · ${item.variation}` : ''}{item.trackStock ? ` · estoque ${item.stock}` : ''}</span>
                  </div>
                </div>
              ))}
              <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto]">
                <input aria-label="Nome do novo item" value={newItemName} onChange={(e) => setNewItemName(e.target.value)} placeholder="Novo produto ou serviço" className="rounded-lg border px-3 py-2" />
                <input aria-label="Preço do novo item em reais" inputMode="decimal" value={newItemPrice} onChange={(e) => setNewItemPrice(e.target.value)} placeholder="Preço opcional" className="rounded-lg border px-3 py-2" />
                <button type="button" disabled={!newItemName.trim()} onClick={() => { const template = buildDefaultSeedProductsForStore(storeInput.trim())[0]; if (!template) return; const cents = Math.round(Number(newItemPrice.replace(',', '.')) * 100); setCatalogReviewItems((prev) => [...prev, { ...template, id: `manual-${Date.now()}`, sku: `ITEM-${Date.now()}`, name: newItemName.trim(), category: segmentDetected || 'Geral', description: '', priceCents: Number.isFinite(cents) ? cents : 0, imageUrl: '', approvedAsset: false, active: true }]); setNewItemName(''); setNewItemPrice(''); }} className="rounded-lg bg-[#09090B] px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Adicionar</button>
              </div>
              <button type="button" data-testid="onboarding-step1-next" disabled={!catalogReviewItems.some((p) => p.name.trim()) || storeInput.trim().replace(/^@/, '').length < 2} onClick={() => { const confirmed = catalogReviewItems.filter((p) => p.name.trim()).map((p) => ({ ...p, approvedAsset: true })); setConfirmedCatalog(confirmed); void fetchPersonalizedFiveQuestions(confirmed); }} className="flex h-12 w-full items-center justify-center rounded-lg bg-[#09090B] px-4 text-sm font-semibold text-white disabled:opacity-40">Continuar</button>
            </motion.section>
          ) : null}

          {/* PASSO 4: 5 PERGUNTAS OBRIGATÓRIAS GERADAS PELO GLM (1 POR TELA + CONTINUAR) */}
          {step === 4 ? (
            <motion.section
              key="step-4"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="space-y-5 rounded-[18px] border border-[#E2E8F0] bg-white p-6 shadow-xs"
              data-testid="ignition-glm-questions-stage"
            >
              {loadingQuestions ? (
                <div className="flex flex-col items-center justify-center gap-4 py-10 text-center" data-testid="ignition-loading-bar-80">
                  <Loader2 className="size-6 animate-spin text-[#09090B]" aria-hidden="true" />
                  <div className="w-full max-w-sm space-y-2">
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div
                        className="h-full rounded-full bg-[#09090B] transition-all duration-500 ease-out"
                        style={{ width: `${loadingProgressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#64748B]">
                      <span>Analisando catálogo</span>
                      <span className="cg-tabular">{loadingProgressPct}%</span>
                    </div>
                  </div>
                  <p className="text-sm font-bold text-[#09090B]">
                    {QUESTION_LOADING_MESSAGES[loadingMessageIdx]}
                  </p>
                  <p className="max-w-sm text-xs text-[#64748B]">
                    Personalizamos perguntas e telas conforme seus produtos reais (0 créditos nesta etapa).
                  </p>
                </div>
              ) : questionsError ? (
                <div className="space-y-4 py-6 text-center">
                  <p className="text-sm font-semibold text-[#EF4444]">{questionsError}</p>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="rounded-[10px] border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-[#475569]"
                    >
                      Voltar e revisar dados
                    </button>
                    <button
                      type="button"
                      onClick={() => void fetchPersonalizedFiveQuestions()}
                      className="rounded-[10px] bg-[#09090B] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Gerar perguntas novamente
                    </button>
                  </div>
                </div>
              ) : currentQ ? (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentQ.id}
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                    className="space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                          Pergunta {questionIndex + 1} de {questionsList.length}
                        </span>
                        <h2 className="mt-1 text-lg font-bold leading-snug text-[#09090B]">
                          {currentQ.title}
                        </h2>
                        {currentQ.helperText ? (
                          <p className="mt-1 text-xs text-[#64748B]">{currentQ.helperText}</p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        data-testid={`ignition-ai-autofill-toggle-${questionIndex}`}
                        onClick={() => setAiDrawerOpen((prev) => !prev)}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all',
                          aiDrawerOpen
                            ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'border-[#E2E8F0] bg-white text-[#09090B] hover:border-[#2563EB] hover:bg-[#F8FAFC]',
                        )}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                        {aiDrawerOpen ? 'Fechar IA' : 'Responder com IA'}
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {aiDrawerOpen ? (
                        <motion.div
                          key="ai-autofill-drawer"
                          initial={{ opacity: 0, height: 0, y: -6 }}
                          animate={{ opacity: 1, height: 'auto', y: 0 }}
                          exit={{ opacity: 0, height: 0, y: -6 }}
                          transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-2.5 rounded-[14px] border border-[#BFDBFE] bg-[#F8FAFF] p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#1E3A8A]">
                                Conte livremente ou anexe um texto/arquivo para a IA preencher esta etapa
                              </span>
                            </div>
                            <textarea
                              rows={3}
                              data-testid={`ignition-ai-autofill-input-${questionIndex}`}
                              value={aiDraftText}
                              onChange={(e) => setAiDraftText(e.target.value)}
                              placeholder="Ex.: Atendemos planos família e empresarial, entrega no mesmo dia até 18h, 10% no Pix..."
                              className="w-full rounded-[10px] border border-[#CBD5E1] bg-white p-2.5 text-xs text-[#09090B] focus:border-[#2563EB] focus:outline-none"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#475569] hover:border-[#94A3B8]">
                                <Paperclip className="h-3.5 w-3.5" />
                                <span>{aiAttachmentName || 'Anexar arquivo (.txt, .csv, .md)'}</span>
                                <input
                                  type="file"
                                  accept=".txt,.md,.csv,.json,text/plain,text/csv,application/json"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    setAiAttachmentName(file.name);
                                    if (file.size <= 120 * 1024 && (/text|json|csv|markdown/i.test(file.type) || /\.(txt|md|csv|json)$/i.test(file.name))) {
                                      const txt = await file.text().catch(() => '');
                                      if (txt.trim()) {
                                        setAiDraftText((prev) => (prev.trim() ? `${prev.trim()}\n\n${txt.slice(0, 12000)}` : txt.slice(0, 12000)));
                                      }
                                    }
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                data-testid={`ignition-ai-autofill-submit-${questionIndex}`}
                                disabled={aiAutofilling || (!aiDraftText.trim() && !aiAttachmentName)}
                                onClick={async () => {
                                  setAiAutofilling(true);
                                  try {
                                    const res = await authenticatedFetch('/api/pipeline/onboarding-autofill', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        rawText: aiDraftText,
                                        attachmentName: aiAttachmentName,
                                        questionTitle: currentQ.title,
                                        questionType: currentQ.type,
                                        options: currentQ.options || [],
                                      }),
                                    });
                                    const data = await res.json().catch(() => ({}));
                                    if (res.ok && data?.ok && data.answerable === false) {
                                      showToast({ type: 'error', message: String(data.clarification || 'O texto não responde à pergunta atual. Revise ou preencha manualmente.') });
                                      return;
                                    }
                                    const isMulti = currentQ.type === 'multi_select_chips' || currentQ.type === 'multi_chips';
                                    const matchedLabel = String(data.selectedLabel || '').trim();
                                    const matchedNote = String(data.customNote || '').trim();
                                    const answerText = String(data.answerText || matchedNote).trim();
                                    const isStructured = currentQ.type === 'service_price_matrix' || currentQ.type === 'catalog_or_table_ingest' || currentQ.type === 'team_roster';
                                    if (res.ok && data?.ok) {
                                      if (isStructured && (aiDraftText.trim() || answerText)) {
                                        const structuredText = currentQ.type === 'team_roster' ? answerText : aiDraftText.trim();
                                        if (!structuredText) throw new Error('A IA não encontrou dados que respondam à pergunta atual.');
                                        if (currentQ.type === 'team_roster' && !structuredText.split('\n').some((line) => line.split('|').length >= 2)) {
                                          throw new Error('A resposta não contém nomes e funções da equipe. Preencha manualmente se esses dados não estiverem disponíveis.');
                                        }
                                        setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: structuredText.slice(0, 12000) }));
                                      } else if (isMulti && matchedLabel) {
                                        setBriefAnswers((prev) => {
                                          const cur = Array.isArray(prev[currentQ.id]) ? (prev[currentQ.id] as string[]) : [];
                                          return {
                                            ...prev,
                                            [currentQ.id]: cur.includes(matchedLabel) ? cur : [...cur, matchedLabel],
                                          };
                                        });
                                      } else if (!isMulti && matchedLabel) {
                                        setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: matchedLabel }));
                                      } else if (!currentQ.options?.length && (matchedNote || aiDraftText.trim())) {
                                        setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: (matchedNote || aiDraftText).trim() }));
                                      }
                                      if (matchedNote) {
                                        setBriefCustomTextNotes((prev) => ({ ...prev, [currentQ.id]: matchedNote.slice(0, 280) }));
                                      }
                                    } else {
                                      throw new Error(String(data?.error || 'Não foi possível interpretar esta resposta com IA.'));
                                    }
                                    setAiDrawerOpen(false);
                                    showToast({ type: 'success', message: 'Preenchido com IA! Revise ou avance quando quiser.' });
                                  } catch (error) {
                                    showToast({ type: 'error', message: error instanceof Error ? error.message : 'Não foi possível preencher esta pergunta.' });
                                  } finally {
                                    setAiAutofilling(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity disabled:opacity-50"
                              >
                                {aiAutofilling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                                {aiAutofilling ? 'Analisando...' : 'Preencher com IA'}
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>

                    {currentQ.type === 'media_upload' ? (
                      <div className="space-y-3 rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                        <label className="flex cursor-pointer items-center gap-2 rounded-[10px] border border-dashed border-[#94A3B8] px-3 py-3 text-xs font-semibold text-[#334155]">
                          <ImagePlus className="size-4" /> {storefrontPhotoUrl ? 'Trocar foto real' : 'Adicionar foto real do negócio'}
                          <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file || file.size > MAX_UPLOAD_BYTES) return;
                            const url = await readImageFileAsDataUrl(file);
                            setStorefrontPhotoUrl(url);
                            setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: `${file.name} · foto real anexada` }));
                          }} />
                        </label>
                        {storefrontPhotoUrl ? <img src={storefrontPhotoUrl} alt="Foto real anexada" className="h-28 w-full rounded-[10px] object-cover" /> : null}
                        <input value={String(briefAnswers[currentQ.id] || '')} onChange={(e) => setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))} placeholder="Bairro, registro profissional ou prova real" className="w-full rounded-[10px] border border-[#E2E8F0] p-3 text-sm" />
                      </div>
                    ) : currentQ.type === 'service_price_matrix' || currentQ.type === 'catalog_or_table_ingest' || currentQ.type === 'team_roster' ? (
                      <div className="space-y-2 rounded-[14px] border border-[#E2E8F0] bg-white p-3.5">
                        <p className="text-[11px] font-semibold text-[#475569]">{currentQ.type === 'team_roster' ? 'Uma pessoa por linha: nome | função | tempo de resposta' : 'Uma oferta por linha: nome | preço | duração ou unidade'}</p>
                        <textarea rows={Math.min(7, Math.max(3, String(briefAnswers[currentQ.id] || '').split('\n').length + 1))} value={String(briefAnswers[currentQ.id] || '')} onChange={(e) => setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))} placeholder={currentQ.type === 'team_roster' ? 'Ex.: Ana | atendimento | responde em 10 min' : 'Ex.: Consulta inicial | R$ 150,00 | 60 min'} className="w-full resize-y rounded-[10px] border border-[#CBD5E1] bg-[#F8FAFC] p-3 font-mono text-xs focus:border-[#2563EB] focus:outline-none" />
                        {currentQ.type === 'catalog_or_table_ingest' ? <label className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-[#CBD5E1] px-3 py-2 text-xs"><Paperclip className="size-4" /> Importar texto ou tabela<input type="file" accept=".txt,.csv,.md,.json" className="hidden" onChange={async (e) => { const file = e.target.files?.[0]; if (file) { const content = (await file.text()).slice(0, 12000); setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: [String(prev[currentQ.id] || ''), content].filter(Boolean).join('\n') })); } }} /></label> : null}
                      </div>
                    ) : currentQ.type === 'short_text_input' || !currentQ.options?.length ? (
                      <textarea
                        rows={3}
                        value={String(briefAnswers[currentQ.id] || '')}
                        onChange={(e) =>
                          setBriefAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                        }
                        placeholder="Digite sua resposta..."
                        className="w-full rounded-[12px] border border-[#E2E8F0] bg-white p-3.5 text-sm text-[#09090B] focus:border-[#2563EB] focus:outline-none"
                      />
                    ) : (
                      <div className="space-y-2.5">
                        {currentQ.options.map((opt) => {
                          const curVal = briefAnswers[currentQ.id];
                          const isMulti = currentQ.type === 'multi_select_chips' || currentQ.type === 'multi_chips';
                          const selected = isMulti
                            ? Array.isArray(curVal) && curVal.includes(opt.label)
                            : curVal === opt.label;
                          return (
                            <button
                              key={opt.id || opt.label}
                              type="button"
                              onClick={() => {
                                setBriefAnswers((prev) => {
                                  if (!isMulti) return { ...prev, [currentQ.id]: opt.label };
                                  const arr = Array.isArray(prev[currentQ.id]) ? (prev[currentQ.id] as string[]) : [];
                                  const next = arr.includes(opt.label)
                                    ? arr.filter((x) => x !== opt.label)
                                    : [...arr, opt.label];
                                  return { ...prev, [currentQ.id]: next };
                                });
                              }}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-[12px] border px-4 py-3 text-left transition-colors',
                                selected
                                  ? 'border-[#09090B] bg-[#F8FAFC]'
                                  : 'border-[#E2E8F0] bg-white hover:border-[#94A3B8]',
                              )}
                            >
                              <div className="min-w-0">
                                <span className="block text-[13.5px] font-semibold text-[#09090B]">
                                  {opt.label}
                                </span>
                                {opt.hint ? (
                                  <span className="mt-0.5 block text-[12px] text-[#64748B]">{opt.hint}</span>
                                ) : null}
                              </div>
                              {selected ? <Check className="size-4 shrink-0 text-[#09090B]" /> : null}
                            </button>
                          );
                        })}

                        {briefCustomTextNotes[currentQ.id] ? (
                          <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs text-[#1E3A8A]">
                            <span className="min-w-0 truncate">
                              <strong>Nota da IA:</strong> {briefCustomTextNotes[currentQ.id]}
                            </span>
                            <button
                              type="button"
                              aria-label="Limpar nota da IA"
                              onClick={() =>
                                setBriefCustomTextNotes((prev) => {
                                  const next = { ...prev };
                                  delete next[currentQ.id];
                                  return next;
                                })
                              }
                              className="shrink-0 rounded p-0.5 text-[#1D4ED8] hover:bg-[#DBEAFE]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (questionIndex > 0) setQuestionIndex((i) => i - 1);
                          else setStep(1);
                        }}
                        className="inline-flex h-12 items-center gap-1.5 rounded-[12px] border border-[#E2E8F0] bg-white px-4 text-[13px] font-semibold text-[#475569] hover:text-[#09090B]"
                      >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        <span>Voltar</span>
                      </button>

                      {questionIndex < questionsList.length - 1 ? (
                        <button
                          type="button"
                          data-testid="ignition-glm-next-btn"
                          onClick={() => {
                            const value = briefAnswers[currentQ.id];
                            if (!(Array.isArray(value) ? value.join(', ') : String(value || '')).trim() && !briefCustomTextNotes[currentQ.id]?.trim()) {
                              showToast({ type: 'error', message: `Responda à pergunta ${questionIndex + 1} antes de continuar.` });
                              return;
                            }
                            setQuestionIndex((i) => i + 1);
                          }}
                          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#09090B] text-[14px] font-semibold text-white hover:bg-[#18181B]"
                        >
                          <span>Continuar</span>
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="ignition-glm-finish-btn"
                          onClick={() => {
                            const value = briefAnswers[currentQ.id];
                            if (!(Array.isArray(value) ? value.join(', ') : String(value || '')).trim() && !briefCustomTextNotes[currentQ.id]?.trim()) {
                              showToast({ type: 'error', message: `Responda à pergunta ${questionIndex + 1} antes de continuar.` });
                              return;
                            }
                            setStep(5);
                          }}
                          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[12px] bg-[#09090B] text-[14px] font-semibold text-white hover:bg-[#18181B]"
                        >
                          <span>Ver Resumo &amp; Carrinho de Telas</span>
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
              ) : null}
            </motion.section>
          ) : null}

          {step === 5 ? (
            <motion.div
              key="step-5"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
            >
              <div className="mb-4 space-y-3 rounded-[18px] border border-[#E2E8F0] bg-white p-5">
                <label className="block text-xs font-bold" htmlFor="ignition-whatsapp-input">WhatsApp de vendas</label>
                <input id="ignition-whatsapp-input" data-testid="ignition-whatsapp-input" type="tel" value={phoneInput} onChange={(e) => { setPhoneInput(formatBrazilPhoneDisplay(e.target.value)); setWhatsappError(''); }} className="h-11 w-full rounded-lg border border-[#E2E8F0] px-3" placeholder="(11) 99999-9999" />
                {whatsappError ? <p role="alert" className="text-xs text-red-600">{whatsappError}</p> : null}
                <label className="block text-xs font-bold" htmlFor="ignition-address-input">Endereço ou área de atendimento (opcional)</label>
                <input id="ignition-address-input" data-testid="ignition-address-input" value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} className="h-11 w-full rounded-lg border border-[#E2E8F0] px-3" />
                <label className="block text-xs font-bold" htmlFor="ignition-pix-input">Chave Pix (opcional)</label>
                <div className="relative"><input id="ignition-pix-input" data-testid="ignition-pix-input" value={pixKey} onChange={(e) => setPixKey(e.target.value)} className="h-11 w-full rounded-lg border border-[#E2E8F0] px-3" />{pixKeyType ? <span className="absolute right-3 top-3 text-xs">{PIX_TYPE_LABELS[pixKeyType]}</span> : null}</div>
              </div>
              <PreBuildPagesCartStep
                businessName={storeInput.trim().replace(/^@/, '') || 'Sua Loja'}
                detectedNiche={(() => {
                  const cleanNm = storeInput.trim().replace(/^@/, '');
                  const curItems = buildCurrentProductsList(cleanNm);
                  const det = classifyBusinessArchetype({
                    segment: briefQuestionsJson?.detectedNiche || segmentDetected || selectedPreset?.segment || '',
                    storeName: cleanNm,
                    products: curItems,
                  });
                  if (det.archetype !== 'varejo_geral') return det.nicheLabel;
                  return (
                    briefQuestionsJson?.detectedNiche ||
                    segmentDetected ||
                    selectedPreset?.segment ||
                    'Comércio Local'
                  );
                })()}
                priceRange={summaryPriceRange}
                totalActiveSkus={
                  Number(understandingSummary?.totalActiveSkus) ||
                  buildCurrentProductsList(storeInput.trim().replace(/^@/, '')).length
                }
                missingPhotosCount={summaryProducts.filter((product) => !product.imageUrl).length}
                topGroups={summaryCategories.map((name) => ({ name, count: summaryProducts.filter((product) => product.category === name).length }))}
                topAnchorName={summaryProducts[0]?.name}
                whatsappDisplay={phoneInput.trim() || undefined}
                flagshipProduct={String(understandingSummary?.flagshipProduct || '')}
                businessGoal={goalText.trim()}
                recommendedSections={
                  Array.isArray(understandingSummary?.recommendedSectionsPreview) &&
                  understandingSummary.recommendedSectionsPreview.length > 0
                    ? (understandingSummary.recommendedSectionsPreview as Array<{
                        id: string;
                        title: string;
                        role: string;
                      }>)
                    : DEFAULT_PLANNED_SECTIONS
                }
                cartPages={cartPages}
                includeAiArtPack={includeAiArtPack}
                onTogglePage={(slug) =>
                  setCartPages((prev) =>
                    prev.map((pg) => (pg.slug === slug ? { ...pg, selected: !pg.selected } : pg)),
                  )
                }
                onAddCustomPage={(title) => {
                  const slug = title
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '')
                    .slice(0, 32) || `tela-${Date.now()}`;
                  setCartPages((prev) => {
                    if (prev.some((p) => p.slug === slug)) return prev;
                    return [
                      ...prev,
                      {
                        slug,
                        title,
                        description: 'Tela extra personalizada criada em paralelo pela IA.',
                        campaignTheme: 'evergreen',
                        creditsCost: 3,
                        selected: true,
                        isCustom: true,
                      },
                    ];
                  });
                }}
                onRemoveCustomPage={(slug) =>
                  setCartPages((prev) => prev.filter((pg) => pg.slug !== slug))
                }
                onBack={() => { setQuestionIndex(Math.max(0, questionsList.length - 1)); setStep(4); }}
                onConfirmBuild={() => void handleFinalizeWithAnswers()}
                submitting={submitting}
                creditBalance={creditBalance}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Pílulas discretas de segmento para teste rápido apenas na Etapa 1 */}
        {step === 1 ? (
          <div className="mt-6 text-center">
            <p className="mb-2.5 text-[12px] font-medium text-[#64748B]">
              Ou preencha um exemplo rápido para testar
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {IGNITION_NICHE_PRESETS.map((preset) => {
                const active = selectedNicheId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`ignition-niche-pill-${preset.id}`}
                    onClick={() => handleSelectNiche(preset)}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                      active
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#09090B]',
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
