import * as React from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  Bell,
  Check,
  ChevronDown,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Sun,
  Truck,
  Upload,
  Wifi,
  WifiOff,
  ImagePlus,
} from 'lucide-react';
import { ActionButton, BentoGrid, BentoTile, HumanErrorCard, ModalContainer, SupportTicketModal, useBentoPulseChain, useToast } from '@/components/ui';
import { LegalDocumentsModal, type LegalTabId } from '@/components/legal/LegalDocumentsModal';
import { toggleDocumentTheme, useDocumentDarkMode } from '@/utils/themeLogos';
import { RedeemCreditCodeCard } from './RedeemCreditCodeCard';
import { cn } from '@/lib/utils';
import {
  useConnectionPhaseInfo,
  type WhatsappRuntimeStatus,
} from '@/hooks/useConnectionPhase';
import {
  createEmptyProfile,
  isValidProductionPhone,
  sanitizePhoneE164,
  type BusinessProfile,
} from '@/schemas/profile.schema';
import {
  updateBusinessProfile,
  type ProfileSnapshot,
} from '@/services/profile-service';
import { authenticatedFetch, supabase } from '@/services/supabase-client';
import {
  getMobileNotificationPermission,
  requestMobileNotificationPermission,
} from '@/utils/audio-alerts';
import { playNotificationSound } from '@/hooks/useHighSaturationNotifications';
import {
  clearExpressFichaDraft,
  formatBrazilPhoneDisplay,
  formatCentsToInputBrl,
  parsePriceBrlToCents,
  SEGMENT_OPTIONS,
  validatePixKeyInput,
  type OnboardingHelpTopic,
  type OnboardingWizardStep,
} from '@/components/views/onboarding';
import { copyTextToClipboard, uploadStorefrontMediaDataUrl } from '@/components/views/storefront/storefront-utils';
import { invalidateAndRecompileCg1 } from '@/hooks/useCgStorefrontCompiler';
import { validateAndOptimizeImageFile } from '@/utils/imageOptimize';
import {
  detectHardwareLowSpec,
  readLowSpecPreference,
  setLowSpecPreference,
  type LowSpecPreference,
} from '@/utils/performance-mode';

export interface SettingsViewProps {
  profile: BusinessProfile;
  owner?: string;
  ownerEmail?: string;
  creditBalance?: number | null;
  runtimeStatus?: WhatsappRuntimeStatus | null;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onProfileUpdated: (snap: ProfileSnapshot) => void;
  onStoreReset?: () => void;
  onOpenCheckout?: () => void;
  onLogout: () => void;
  onOpenExpressWizard?: (step?: OnboardingWizardStep) => void;
  onOpenWhatsApp?: () => void;
  onOpenPreview?: () => void;
  onOpenWelcome?: () => void;
  onOpenHelp?: (topic?: OnboardingHelpTopic) => void;
}

type HelpCategory = 'all' | 'store' | 'whatsapp' | 'orders';

interface HelpFaqItem {
  id: string;
  category: Exclude<HelpCategory, 'all'>;
  question: string;
  answer: string;
  steps: string[];
}

const HELP_FAQ_ITEMS: HelpFaqItem[] = [
  {
    id: 'publish-without-bot',
    category: 'store',
    question: 'Posso publicar minha vitrine antes de conectar o WhatsApp automático?',
    answer:
      'Sim! Assim que sua loja tiver nome, número de WhatsApp válido e pelo menos 1 produto ativo, você já pode publicar a vitrine.',
    steps: [
      'Seus clientes montam a sacola e enviam o pedido pronto direto para o seu WhatsApp pelo link direto.',
      'Quando quiser atender com o painel integrado, basta conectar o QR Code na aba WhatsApp.',
    ],
  },
  {
    id: 'product-without-photo',
    category: 'store',
    question: 'Como cadastrar produtos se eu ainda não tiver foto?',
    answer:
      'Você não precisa esperar pelas fotos para começar a vender. Se não enviar imagem, criamos uma capa limpa automaticamente.',
    steps: [
      'Abra Minha Loja e clique em Cadastrar Novo Produto.',
      'Informe nome e preço em reais; a imagem padrão já fica pronta para publicação.',
      'Depois você pode trocar pela foto real ou copiar um prompt de foto IA.',
    ],
  },
  {
    id: 'pix-key-setup',
    category: 'orders',
    question: 'Como configurar minha Chave Pix para recebimento?',
    answer:
      'Sua chave Pix informada nesta tela é exibida aos clientes e sugerida nas respostas rápidas de pagamento.',
    steps: [
      'Preencha seu CPF, CNPJ, e-mail, celular ou chave aleatória no bloco Chave Pix.',
      'Se preferir, clique em "Usar meu WhatsApp como Pix" e salve os dados da loja.',
    ],
  },
  {
    id: 'whatsapp-qr-expired',
    category: 'whatsapp',
    question: 'O que fazer se o QR Code expirar ou o WhatsApp desconectar?',
    answer:
      'Por segurança, o QR Code tem validade de 45 segundos. Se vencer ou o aparelho desconectar, gere um novo código em um clique.',
    steps: [
      'Acesse a aba WhatsApp no menu.',
      'Clique em "Gerar novo QR Code" e aponte a câmera em Aparelhos Conectados no celular.',
      'Mesmo enquanto desconectado, sua vitrine online continua funcionando com link direto.',
    ],
  },
  {
    id: 'manual-sale-balance',
    category: 'orders',
    question: 'Como lançar uma venda de balcão e corrigir um status cancelado?',
    answer:
      'Na aba Pedidos você registra vendas presenciais ou do Instagram e alterna o status de qualquer pedido sem perder o histórico.',
    steps: [
      'Clique em "Registrar Venda Manual" na aba Pedidos e escolha o item ou valor avulso.',
      'Para ajustar ou reverter um pedido cancelado, clique em "Ver Detalhes" e selecione o novo status.',
    ],
  },
  {
    id: 'offline-zip-backup',
    category: 'store',
    question: 'Como salvar uma cópia da minha vitrine ou usar o guia sem internet?',
    answer:
      'Você pode baixar um pacote ZIP completo da vitrine na aba Minha Loja e consultar esta Central de Ajuda mesmo offline.',
    steps: [
      'Na aba Minha Loja, clique em "Baixar Loja (.ZIP)" para exportar páginas e catálogo.',
      'Esta Central de Ajuda permanece 100% disponível no navegador mesmo sem conexão.',
    ],
  },
];

const PIX_DISCOUNT_PRESETS = [0, 5, 10] as const;

function evaluatePasswordStrength(password: string): {
  level: 'weak' | 'medium' | 'strong';
  label: string;
  barClass: string;
  widthClass: string;
} {
  if (!password) {
    return { level: 'weak', label: 'Digite sua nova senha', barClass: 'bg-slate-200', widthClass: 'w-0' };
  }
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (password.length < 6 || score <= 2) {
    return { level: 'weak', label: 'Senha fraca', barClass: 'bg-[#EF4444]', widthClass: 'w-1/3' };
  }
  if (score <= 3) {
    return { level: 'medium', label: 'Senha média', barClass: 'bg-[#F59E0B]', widthClass: 'w-2/3' };
  }
  return { level: 'strong', label: 'Senha forte', barClass: 'bg-[#16A34A]', widthClass: 'w-full' };
}

export function SettingsView({
  profile,
  owner,
  ownerEmail,
  creditBalance,
  runtimeStatus,
  onToggleDarkMode,
  onProfileUpdated,
  onStoreReset,
  onOpenCheckout,
  onLogout,
  onOpenExpressWizard,
  onOpenWhatsApp,
  onOpenPreview,
  onOpenWelcome,
  onOpenHelp,
}: SettingsViewProps) {
  const { showToast } = useToast();
  const isDark = useDocumentDarkMode();
  const phaseInfo = useConnectionPhaseInfo(profile, runtimeStatus);
  const [supportModalOpen, setSupportModalOpen] = React.useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = React.useState<'store' | 'desktop' | 'credits' | 'backup'>('store');
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [hoveredBentoId, setHoveredBentoId] = React.useState<string | null>(null);
  const { pulsingId, triggerChain } = useBentoPulseChain();

  // Desktop Windows (.exe) prefs & Backup state
  const [minimizeToTray, setMinimizeToTray] = React.useState<boolean>(
    profile.desktopPrefs?.minimizeToTray !== false,
  );
  const [soundNewOrder, setSoundNewOrder] = React.useState<boolean>(
    profile.desktopPrefs?.soundNewOrder !== false,
  );
  const [soundHumanAlert, setSoundHumanAlert] = React.useState<boolean>(
    profile.desktopPrefs?.soundHumanAlert !== false,
  );
  const [lowCreditEmailAlert, setLowCreditEmailAlert] = React.useState<boolean>(
    profile.desktopPrefs?.lowCreditEmailAlert !== false,
  );
  const [offlineEmailAlert, setOfflineEmailAlert] = React.useState<boolean>(
    profile.desktopPrefs?.offlineEmailAlert !== false,
  );
  const [savingDesktopPrefs, setSavingDesktopPrefs] = React.useState(false);
  const [exportingBackup, setExportingBackup] = React.useState(false);
  const [restoringBackup, setRestoringBackup] = React.useState(false);
  const [restoreError, setRestoreError] = React.useState('');
  const [lastBackupInfo, setLastBackupInfo] = React.useState<{ sha256: string; sizeBytes: number } | null>(null);
  const backupFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [creditBalanceSnapshot, setCreditBalanceSnapshot] = React.useState<number | null>(null);
  const [lowSpecPref, setLowSpecPref] = React.useState<LowSpecPreference>(() => readLowSpecPreference());
  const isHardwareLowSpec = React.useMemo(() => detectHardwareLowSpec(), []);

  // TELA 30: Dados da Loja & Pix
  const [businessName, setBusinessName] = React.useState(profile.business?.name ?? '');
  const [segment, setSegment] = React.useState(profile.business?.segment || 'Geral');
  const [phoneInput, setPhoneInput] = React.useState(() =>
    formatBrazilPhoneDisplay(profile.whatsapp?.phoneE164 || profile.whatsapp?.displayPhone || ''),
  );
  const [address, setAddress] = React.useState(profile.business?.address ?? '');
  const [hours, setHours] = React.useState(profile.business?.hours || 'Seg a Sáb · 09h às 19h');
  const [deliveryEnabled, setDeliveryEnabled] = React.useState(profile.delivery?.deliveryEnabled !== false);
  const [pickupEnabled, setPickupEnabled] = React.useState(profile.delivery?.pickupEnabled !== false);
  const [deliveryFeeInput, setDeliveryFeeInput] = React.useState(() =>
    formatCentsToInputBrl(profile.delivery?.defaultFeeCents ?? 0),
  );
  const [deliveryAreasText, setDeliveryAreasText] = React.useState(() =>
    (profile.delivery?.areas ?? []).join(', '),
  );
  const [pickupHours, setPickupHours] = React.useState(
    profile.delivery?.pickupHours || 'Seg a Sáb · 09h às 18h',
  );
  const [pixKey, setPixKey] = React.useState(profile.payment?.pixKey ?? '');
  const [pixDiscountPercent, setPixDiscountPercent] = React.useState(
    profile.payment?.pixDiscountPercent ?? 0,
  );
  const [isSaving, setIsSaving] = React.useState(false);
  const [savedStoreNotice, setSavedStoreNotice] = React.useState(false);
  const [uploadingLogo, setUploadingLogo] = React.useState(false);
  const logoFileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Sync form when profile updates externally (e.g., wizard or reset)
  React.useEffect(() => {
    setBusinessName(profile.business?.name ?? '');
    setSegment(profile.business?.segment || 'Geral');
    setPhoneInput(
      formatBrazilPhoneDisplay(profile.whatsapp?.phoneE164 || profile.whatsapp?.displayPhone || ''),
    );
    setAddress(profile.business?.address ?? '');
    setHours(profile.business?.hours || 'Seg a Sáb · 09h às 19h');
    setDeliveryEnabled(profile.delivery?.deliveryEnabled !== false);
    setPickupEnabled(profile.delivery?.pickupEnabled !== false);
    setDeliveryFeeInput(formatCentsToInputBrl(profile.delivery?.defaultFeeCents ?? 0));
    setDeliveryAreasText((profile.delivery?.areas ?? []).join(', '));
    setPickupHours(profile.delivery?.pickupHours || 'Seg a Sáb · 09h às 18h');
    setPixKey(profile.payment?.pixKey ?? '');
    setPixDiscountPercent(profile.payment?.pixDiscountPercent ?? 0);
    setMinimizeToTray(profile.desktopPrefs?.minimizeToTray !== false);
    setSoundNewOrder(profile.desktopPrefs?.soundNewOrder !== false);
    setSoundHumanAlert(profile.desktopPrefs?.soundHumanAlert !== false);
    setLowCreditEmailAlert(profile.desktopPrefs?.lowCreditEmailAlert !== false);
    setOfflineEmailAlert(profile.desktopPrefs?.offlineEmailAlert !== false);
  }, [profile]);

  // C82 / BUG-F06-02: Sanitização PII inline para diagnóstico copiado
  const scrubDiagnosticString = (raw: string): string =>
    String(raw || '')
      .replace(/\bBearer\s+[A-Za-z0-9\-_.~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
      .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b/g, '[REDACTED_JWT]')
      .replace(/\b(?:sb_[a-z]+_[A-Za-z0-9_-]{8,}|sbp_[A-Za-z0-9]{12,}|sk_(?:live|test)_[A-Za-z0-9]{8,})\b/g, '[REDACTED_KEY]')
      .replace(/\b([A-Za-z0-9._%+-])([A-Za-z0-9._%+-]*)(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, '$1***$3')
      .replace(/(\+?55[\s-]?\(?\d{2}\)?[\s-]?\d{4,5}[\s-]?)(\d{4})\b/g, '+55 (**)...$2');

  const isStoreDirty =
    businessName.trim() !== (profile.business?.name ?? '').trim() ||
    address.trim() !== (profile.business?.address ?? '').trim() ||
    pixKey.trim() !== (profile.payment?.pixKey ?? '').trim() ||
    hours.trim() !== (profile.business?.hours || 'Seg a Sáb · 09h às 19h').trim();

  React.useEffect(() => {
    if (!owner) return;
    authenticatedFetch('/api/credits/balance', undefined, owner)
      .then((r) => r.json().catch(() => null))
      .then((json) => {
        if (typeof json?.balance === 'number') setCreditBalanceSnapshot(json.balance);
      })
      .catch(() => {});
  }, [owner]);

  const handleSaveDesktopPrefs = async () => {
    if (savingDesktopPrefs) return;
    setSavingDesktopPrefs(true);
    try {
      const snap = await updateBusinessProfile(
        (draft) => {
          draft.desktopPrefs = {
            minimizeToTray,
            soundNewOrder,
            soundHumanAlert,
            lowCreditEmailAlert,
            offlineEmailAlert,
          };
        },
        undefined,
        owner,
      );
      onProfileUpdated(snap);
      showToast({ type: 'success', message: 'Preferências Desktop (.exe) salvas!', durationMs: 3000 });
    } catch {
      showToast({ type: 'error', message: 'Falha ao salvar preferências desktop.', durationMs: 3500 });
    } finally {
      setSavingDesktopPrefs(false);
    }
  };

  const handleExportZipBackup = async () => {
    if (exportingBackup) return;
    setExportingBackup(true);
    try {
      const res = await authenticatedFetch('/api/workspace/backup-export?format=json', undefined, owner);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.zipBase64) {
        throw new Error(json?.error || 'Falha ao gerar backup completo (.zip).');
      }
      setLastBackupInfo({ sha256: String(json.sha256 || ''), sizeBytes: Number(json.sizeBytes || 0) });
      const bin = atob(String(json.zipBase64));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = String(json.filename || 'companygen-backup.zip');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast({
        type: 'success',
        message: 'Backup completo (.zip) gerado com sucesso!',
        durationMs: 3200,
      });
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao exportar backup.',
        durationMs: 3500,
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleRestoreZipFile = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file || restoringBackup) return;
    setRestoringBackup(true);
    setRestoreError('');
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (let i = 0; i < buf.length; i += 1) binary += String.fromCharCode(buf[i]);
      const zipBase64 = btoa(binary);
      const res = await authenticatedFetch(
        '/api/workspace/backup-restore',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ zipBase64 }),
        },
        owner,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Não foi possível restaurar o backup.');
      }
      if (json.profile) {
        onProfileUpdated({ revision: Number(json.revision || 1), profile: json.profile, provider: 'supabase' });
      }
      showToast({ type: 'success', message: 'Dados restaurados com segurança!', durationMs: 3500 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Snapshot inválido ou corrompido.';
      setRestoreError(msg);
      showToast({ type: 'error', message: msg, durationMs: 4000 });
    } finally {
      setRestoringBackup(false);
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';
    }
  };

  // Security Modals: Alterar Senha & Confirmar Saída
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showCurrentPwd, setShowCurrentPwd] = React.useState(false);
  const [showNewPwd, setShowNewPwd] = React.useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = React.useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = React.useState(false);

  const [logoutModalOpen, setLogoutModalOpen] = React.useState(false);
  const logoutCancelRef = React.useRef<HTMLButtonElement | null>(null);
  const [legalModalOpen, setLegalModalOpen] = React.useState(false);
  const [legalTab, setLegalTab] = React.useState<LegalTabId>('privacy');
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = React.useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = React.useState('');
  const [isDeletingAccount, setIsDeletingAccount] = React.useState(false);
  const [isResettingAccount, setIsResettingAccount] = React.useState(false);

  const handleResetAccount = async () => {
    if (isResettingAccount) return;
    if (!window.confirm('Resetar a conta vai apagar loja, catálogo, vitrine e onboarding para começar do zero, mantendo seu login. Continuar?')) {
      return;
    }
    setIsResettingAccount(true);
    try {
      const res = await authenticatedFetch('/api/account/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }, owner);
      if (!res.ok) throw new Error('Falha ao resetar conta');
      try {
        localStorage.removeItem('cg_onboarding_draft_v1');
        sessionStorage.removeItem('cg_signup_draft_v1');
      } catch {}
      showToast({ type: 'success', message: 'Conta resetada! Recarregando do zero...', durationMs: 2500 });
      window.location.reload();
    } catch {
      showToast({ type: 'error', message: 'Não foi possível resetar a conta agora.', durationMs: 3500 });
    } finally {
      setIsResettingAccount(false);
    }
  };

  // TELA 31: Resetar Dados da Loja (Dupla Confirmação alertdialog + initialFocus="cancel")
  const [resetStep1Open, setResetStep1Open] = React.useState(false);
  const [resetStep2Open, setResetStep2Open] = React.useState(false);
  const [resetConfirmText, setResetConfirmText] = React.useState('');
  const [isResetting, setIsResetting] = React.useState(false);
  const resetStep1CancelRef = React.useRef<HTMLButtonElement | null>(null);
  const resetStep2CancelRef = React.useRef<HTMLButtonElement | null>(null);

  // TELA 32: Central de Ajuda & Suporte Offline-Capable
  const [isOnline, setIsOnline] = React.useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [helpSearch, setHelpSearch] = React.useState('');
  const [helpCategory, setHelpCategory] = React.useState<HelpCategory>('all');
  const [openFaqIds, setOpenFaqIds] = React.useState<Record<string, boolean>>({
    'publish-without-bot': true,
  });
  const [copiedDiagnostic, setCopiedDiagnostic] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  React.useEffect(() => {
    if (!copiedDiagnostic) return;
    const t = window.setTimeout(() => setCopiedDiagnostic(false), 2500);
    return () => window.clearTimeout(t);
  }, [copiedDiagnostic]);

  // Validations (TELA 30)
  const cleanName = businessName.trim();
  const isNameValid = cleanName.length >= 2;
  const phoneE164 = sanitizePhoneE164(phoneInput);
  const isPhoneValid = isValidProductionPhone(phoneE164);
  const pixCheck = validatePixKeyInput(pixKey);
  const hasDeliveryMethod = deliveryEnabled || pickupEnabled;
  const canSaveStore =
    isNameValid && isPhoneValid && pixCheck.valid && hasDeliveryMethod && !isSaving;
  const readinessScore =
    (isNameValid ? 25 : 0) +
    (isPhoneValid ? 25 : 0) +
    (pixKey.trim() && pixCheck.valid ? 25 : 0) +
    ((profile.catalog?.products?.length || 0) > 0 || profile.publishedStore?.published ? 25 : 0);

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    try {
      const opt = await validateAndOptimizeImageFile(file);
      let finalLogoUrl = opt.dataUrl;
      if (owner && owner !== 'default') {
        try {
          const uploadedUrl = await uploadStorefrontMediaDataUrl({
            ownerId: owner,
            slotId: 'brand_logo',
            dataUrl: opt.dataUrl,
          });
          if (uploadedUrl) finalLogoUrl = uploadedUrl;
        } catch {
          // Mantem DataURL otimizado se endpoint remoto falhar
        }
      }
      const snap = await updateBusinessProfile(
        (draft) => {
          draft.brand = {
            ...draft.brand,
            logoUrl: finalLogoUrl,
          };
        },
        undefined,
        owner,
      );
      onProfileUpdated(snap);
      await invalidateAndRecompileCg1(owner);
      showToast({
        type: 'success',
        message: 'Logo da loja salva e sincronizada na vitrine!',
        durationMs: 3200,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nao foi possivel enviar a logo.';
      showToast({ type: 'error', message: msg, durationMs: 4000 });
    } finally {
      setUploadingLogo(false);
    }
  }

  async function saveStoreProfileData() {
    if (!canSaveStore) return;
    setIsSaving(true);
    try {
      const feeCents = parsePriceBrlToCents(deliveryFeeInput);
      const areas = deliveryAreasText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const snap = await updateBusinessProfile(
        (draft) => {
          draft.business = {
            ...draft.business,
            name: cleanName,
            segment: segment.trim() || 'Geral',
            address: address.trim(),
            hours: hours.trim() || 'Seg a Sáb · 09h às 19h',
          };
          draft.whatsapp = {
            ...draft.whatsapp,
            phoneE164,
            displayPhone: formatBrazilPhoneDisplay(phoneE164),
          };
          draft.delivery = {
            ...draft.delivery,
            deliveryEnabled,
            pickupEnabled,
            defaultFeeCents: feeCents,
            areas,
            pickupHours: pickupHours.trim() || 'Seg a Sáb · 09h às 18h',
          };
          draft.payment = {
            ...draft.payment,
            pixKey: pixKey.trim(),
            pixDiscountPercent,
          };
        },
        undefined,
        owner,
      );

      onProfileUpdated(snap);
      setSavedStoreNotice(true);
      triggerChain(['hero-store', 'credits', 'whatsapp', 'backup']);
      showToast({
        type: 'success',
        message: 'Configurações salvas com sucesso!',
        durationMs: 3000,
      });
    } catch {
      showToast({
        type: 'error',
        message: 'Não foi possível salvar as configurações. Tente novamente.',
        durationMs: 4000,
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveStore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await saveStoreProfileData();
  }

  // Password Change (Security Modal)
  const passwordStrength = evaluatePasswordStrength(newPassword);
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const canSubmitPassword =
    currentPassword.length > 0 &&
    newPassword.length >= 6 &&
    newPassword === confirmPassword &&
    !isUpdatingPassword;

  async function handleSubmitPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmitPassword) return;
    setIsUpdatingPassword(true);
    try {
      if (ownerEmail) {
        const { error: verifyError } = await supabase.auth.signInWithPassword({
          email: ownerEmail,
          password: currentPassword,
        });
        if (verifyError) {
          showToast({
            type: 'error',
            message: 'Senha atual incorreta. Verifique e tente novamente.',
            durationMs: 3500,
          });
          setIsUpdatingPassword(false);
          return;
        }
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        showToast({
          type: 'error',
          message: 'Não foi possível alterar a senha agora. Tente novamente.',
          durationMs: 3500,
        });
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordModalOpen(false);
      showToast({
        type: 'success',
        message: 'Senha de acesso alterada com sucesso!',
        durationMs: 3000,
      });
    } catch {
      showToast({
        type: 'error',
        message: 'Senha atual incorreta. Verifique e tente novamente.',
        durationMs: 3500,
      });
    } finally {
      setIsUpdatingPassword(false);
    }
  }

  function handleConfirmLogout() {
    setLogoutModalOpen(false);
    showToast({
      type: 'neutral',
      message: 'Sessão encerrada com segurança.',
      durationMs: 2000,
    });
    onLogout();
  }

  // TELA 31: Double confirmation reset
  const isResetWordMatch = resetConfirmText.trim().toUpperCase() === 'RESETAR';

  async function handleExecuteStoreReset() {
    if (!isResetWordMatch || isResetting) return;
    setIsResetting(true);
    try {
      const snap = await updateBusinessProfile(
        (draft) => {
          const fresh = createEmptyProfile();
          draft.onboarding = fresh.onboarding;
          draft.business = fresh.business;
          draft.whatsapp = fresh.whatsapp;
          draft.payment = fresh.payment;
          draft.delivery = fresh.delivery;
          draft.brand = fresh.brand;
          draft.catalog = fresh.catalog;
          draft.publishedStore = fresh.publishedStore;
          if ('storeLayout' in fresh && fresh.storeLayout !== undefined) {
            draft.storeLayout = fresh.storeLayout;
          }
          if ('shipping' in fresh && fresh.shipping !== undefined) {
            draft.shipping = fresh.shipping;
          }
        },
        { publish: false },
        owner,
      );
      clearExpressFichaDraft(owner);
      setResetStep2Open(false);
      setResetStep1Open(false);
      setResetConfirmText('');
      onProfileUpdated(snap);
      onStoreReset?.();
      showToast({
        type: 'neutral',
        title: 'Loja reiniciada',
        message: 'Todos os dados da loja foram zerados. Configure sua nova vitrine agora.',
        durationMs: 3500,
      });
    } catch {
      showToast({
        type: 'error',
        message: 'Não foi possível resetar os dados agora. Tente novamente.',
        durationMs: 4000,
      });
    } finally {
      setIsResetting(false);
    }
  }

  // TELA 32: Offline FAQ filtering & diagnostic summary copy
  const filteredFaqs = React.useMemo(() => {
    const q = helpSearch.trim().toLowerCase();
    return HELP_FAQ_ITEMS.filter((item) => {
      if (helpCategory !== 'all' && item.category !== helpCategory) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.steps.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [helpSearch, helpCategory]);

  async function handleCopyDiagnostic() {
    const activeCount = (profile.catalog?.products ?? []).filter((p) => p.active !== false).length;
    const isDesktopEnv = Boolean((window as unknown as { companygenDesktop?: { isDesktop?: boolean } }).companygenDesktop?.isDesktop);
    const summary = scrubDiagnosticString(
      [
        `Diagnóstico Técnico Sanitizado — CompanyGen`,
        `Loja: ${profile.business?.name?.trim() || 'Não informado'}`,
        `Produtos ativos: ${activeCount}`,
        `Vitrine publicada: ${profile.publishedStore?.published ? 'Sim' : 'Não'}`,
        `Canal WhatsApp: ${phaseInfo.labelPT}`,
        `Ambiente Desktop .exe: ${isDesktopEnv ? 'Electron Ativo (v1.0)' : 'Navegador Web'}`,
        `Bandeja ativa: ${minimizeToTray ? 'Sim' : 'Não'} | Alertas <15cr: ${lowCreditEmailAlert ? 'Sim' : 'Não'}`,
        `Chave Pix configurada: ${profile.payment?.pixKey?.trim() ? 'Sim (oculta)' : 'Não'}`,
        `Status de rede: ${isOnline ? 'Online' : 'Offline'}`,
      ].join('\n'),
    );

    const ok = await copyTextToClipboard(summary);
    if (ok) {
      setCopiedDiagnostic(true);
      showToast({
        type: 'success',
        message: 'Relatório de suporte copiado!',
        durationMs: 3000,
      });
    }
  }

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const storeFormRef = React.useRef<HTMLFormElement | null>(null);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && activeSettingsTab === 'store' && isStoreDirty) {
        e.preventDefault();
        storeFormRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSettingsTab, isStoreDirty]);

  const displayCreditsValue =
    typeof creditBalance === 'number'
      ? creditBalance
      : typeof creditBalanceSnapshot === 'number'
        ? creditBalanceSnapshot
        : 0;

  return (
    <div
      data-testid="settings-view"
      className="min-h-full w-full bg-[#F8FAFC] px-5 py-6 pb-24 text-[#09090B] dark:bg-[#18181B] dark:text-white sm:px-8 min-[769px]:pb-10"
    >
      <div className="mx-auto max-w-[1360px] space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-[32px] font-extrabold leading-none tracking-[-0.03em] text-[#09090B] dark:text-white sm:text-[40px]">
              Ajustes
            </h1>
            <p className="mt-1.5 text-sm font-semibold text-[#334155] dark:text-slate-300">
              {ownerEmail || 'Conta conectada'} · Controle sua loja, créditos, tema e segurança em 1 toque.
            </p>
          </div>
          {isStoreDirty ? (
            <span className="rounded-full border border-amber-400 bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
              Alterações pendentes · Ctrl+S
            </span>
          ) : null}
        </header>

        {/* BENTOGUIDE AVANÇADO: 4 colunas desktop, 1 col mobile (Hero no topo), gap 16px, raio 24px, padding 24px, 6 tiles */}
        <BentoGrid data-testid="settings-bento-grid" ariaLabel="Ajustes em BentoGrid">
          {/* TILE 1 — HERO 2x2: Identidade, Pix & Prontidão ao Vivo */}
          <BentoTile
            id="hero-store"
            variant="hero"
            data-testid="settings-bento-hero"
            isHovered={hoveredBentoId === 'hero-store'}
            hasAnyHovered={hoveredBentoId !== null}
            isPulsing={pulsingId === 'hero-store'}
            onHoverChange={setHoveredBentoId}
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                    Identidade, WhatsApp & Pix
                  </span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="cg-tabular text-4xl font-black tracking-tight text-[#09090B] dark:text-white">
                      {readinessScore}%
                    </span>
                    <span className="text-xs font-bold text-[#10B981]">pronta para vender</span>
                  </div>
                </div>
                <svg viewBox="0 0 44 44" className="size-11 shrink-0 -rotate-90" aria-hidden="true">
                  <circle cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="4.5" />
                  <circle
                    cx="22"
                    cy="22"
                    r="18"
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.round((readinessScore / 100) * 113.1)} 113.1`}
                  />
                </svg>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block text-[11px] font-extrabold text-[#09090B] dark:text-slate-200">
                    Nome da Loja *
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    data-testid="settings-bento-store-name"
                    value={businessName}
                    onChange={(e) => {
                      setBusinessName(e.target.value);
                      setSavedStoreNotice(false);
                    }}
                    className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#09090B] focus:border-[#09090B] focus:outline-none dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[11px] font-extrabold text-[#09090B] dark:text-slate-200">
                    WhatsApp (DDD) *
                  </span>
                  <input
                    type="tel"
                    data-testid="settings-bento-whatsapp"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(formatBrazilPhoneDisplay(e.target.value))}
                    className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#09090B] focus:border-[#09090B] focus:outline-none dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="block text-[11px] font-extrabold text-[#09090B] dark:text-slate-200">
                    Chave Pix Oficial
                  </span>
                  <input
                    type="text"
                    data-testid="settings-bento-pix"
                    value={pixKey}
                    onChange={(e) => setPixKey(e.target.value)}
                    placeholder="CPF, CNPJ, E-mail ou Celular"
                    className="min-h-[42px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#09090B] focus:border-[#09090B] focus:outline-none dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 sm:col-span-2 dark:border-white/15 dark:bg-[#18181B]">
                  <div className="flex min-w-0 items-center gap-3">
                    {profile.brand?.logoUrl ? (
                      <img
                        src={profile.brand.logoUrl}
                        alt="Logo da loja"
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-contain bg-white p-0.5 dark:border-white/15 dark:bg-zinc-900"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400 dark:border-white/20 dark:bg-zinc-900">
                        <ImagePlus className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-extrabold text-[#09090B] dark:text-slate-200">
                        Logotipo da Loja
                      </p>
                      <p className="truncate text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
                        {profile.brand?.logoUrl ? 'Logo configurada no cabecalho da vitrine' : 'Suba PNG, JPG ou WEBP da sua marca'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={logoFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/*"
                      className="hidden"
                      data-testid="settings-logo-file-input"
                      onChange={handleLogoFileChange}
                    />
                    <ActionButton
                      variant="secondary"
                      size={44}
                      type="button"
                      disabled={uploadingLogo}
                      data-testid="settings-logo-upload-btn"
                      onClick={() => logoFileInputRef.current?.click()}
                    >
                      <Upload className="mr-1.5 h-3.5 w-3.5" />
                      {uploadingLogo ? 'Enviando...' : profile.brand?.logoUrl ? 'Trocar logo' : 'Subir logo'}
                    </ActionButton>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-4 dark:border-white/10">
              {onOpenExpressWizard ? (
                <button
                  type="button"
                  data-testid="settings-bento-onboarding-btn"
                  onClick={() => onOpenExpressWizard(1)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                >
                  <Sparkles className="size-3.5 text-[#2563EB]" />
                  <span>Assistente Guiado</span>
                </button>
              ) : <span />}

              <ActionButton
                type="button"
                variant="primary"
                size={44}
                disabled={!canSaveStore}
                isLoading={isSaving}
                data-testid="settings-bento-save-btn"
                leftIcon={<Save className="size-4" />}
                onClick={() => void saveStoreProfileData()}
              >
                Salvar Identidade
              </ActionButton>
            </div>
          </BentoTile>

          {/* TILE 2 — WIDE 2x1: Créditos & Recarga Rápida */}
          <BentoTile
            id="credits"
            variant="wide"
            data-testid="settings-bento-credits"
            isHovered={hoveredBentoId === 'credits'}
            hasAnyHovered={hoveredBentoId !== null}
            isPulsing={pulsingId === 'credits'}
            onHoverChange={setHoveredBentoId}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                  Créditos IA Disponíveis
                </span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="cg-tabular text-3xl font-black text-[#09090B] dark:text-white">
                    {displayCreditsValue.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cr
                  </span>
                  <span className="cg-tabular text-xs font-bold text-[#334155] dark:text-slate-300">
                    (~{Math.floor(displayCreditsValue * 10).toLocaleString('pt-BR')} msgs WPP)
                  </span>
                </div>
              </div>
              <button
                type="button"
                data-testid="settings-top-plans-btn"
                onClick={() => {
                  if (onOpenCheckout) onOpenCheckout();
                  else window.dispatchEvent(new CustomEvent('companygen:open-checkout'));
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3.5 text-xs font-extrabold text-white transition hover:bg-[#18181B] dark:bg-white dark:text-[#09090B]"
              >
                <CreditCard className="size-3.5" aria-hidden="true" />
                <span>Planos & Recarga</span>
              </button>
            </div>

            <div className="mt-3">
              <RedeemCreditCodeCard
                userId={owner}
                compact
                onRedeemed={({ newBalance }) => {
                  setCreditBalanceSnapshot(newBalance);
                  triggerChain(['credits', 'hero-store']);
                }}
              />
            </div>
          </BentoTile>

          {/* TILE 3 — STANDARD 1x1: Tema Claro / Escuro (1 toque) */}
          <BentoTile
            id="theme"
            variant="standard"
            interactive
            data-testid="settings-bento-theme"
            isHovered={hoveredBentoId === 'theme'}
            hasAnyHovered={hoveredBentoId !== null}
            isPulsing={pulsingId === 'theme'}
            onHoverChange={setHoveredBentoId}
            onClick={() => {
              const next = toggleDocumentTheme();
              onToggleDarkMode?.();
              triggerChain(['theme', 'hero-store', 'performance']);
              showToast({
                type: 'success',
                message: next ? 'Tema Escuro ativado.' : 'Tema Claro (branco sólido) ativado.',
                durationMs: 2200,
              });
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                Tema Visual
              </span>
              {isDark ? (
                <Moon className="size-5 text-white" aria-hidden="true" />
              ) : (
                <Sun className="size-5 text-[#09090B]" aria-hidden="true" />
              )}
            </div>
            <div className="my-2">
              <span className="block text-2xl font-black text-[#09090B] dark:text-white">
                {isDark ? 'Escuro' : 'Claro'}
              </span>
              <span className="text-[11px] font-bold text-[#334155] dark:text-slate-300">
                1 toque para alternar
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full border border-[#CBD5E1] dark:border-white/20" aria-hidden="true">
              <span className="w-1/2 bg-white" />
              <span className="w-1/2 bg-[#18181B]" />
            </div>
          </BentoTile>

          {/* TILE 4 — STANDARD 1x1: Modo PC Leve (1 toque) */}
          <BentoTile
            id="performance"
            variant="standard"
            interactive
            data-testid="settings-bento-performance"
            isHovered={hoveredBentoId === 'performance'}
            hasAnyHovered={hoveredBentoId !== null}
            isPulsing={pulsingId === 'performance'}
            onHoverChange={setHoveredBentoId}
            onClick={() => {
              const nextOrder: LowSpecPreference =
                lowSpecPref === 'auto' ? 'on' : lowSpecPref === 'on' ? 'off' : 'auto';
              setLowSpecPref(nextOrder);
              const activeNow = setLowSpecPreference(nextOrder);
              triggerChain(['performance', 'whatsapp']);
              showToast({
                type: 'success',
                message: activeNow
                  ? 'Modo PC Leve ativado!'
                  : `Modo visual: ${nextOrder === 'auto' ? 'Automático' : 'Padrão completo'}.`,
                durationMs: 2400,
              });
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                Desempenho
              </span>
              <Monitor className="size-5 text-[#2563EB] dark:text-[#38BDF8]" aria-hidden="true" />
            </div>
            <div className="my-2">
              <span className="block text-2xl font-black text-[#09090B] dark:text-white">
                {lowSpecPref === 'on' ? 'PC Leve' : lowSpecPref === 'off' ? 'Completo' : isHardwareLowSpec ? 'Auto Leve' : 'Auto'}
              </span>
              <span className="text-[11px] font-bold text-[#334155] dark:text-slate-300">
                1 toque para alternar
              </span>
            </div>
            <div className="flex items-end gap-1 h-3" aria-hidden="true">
              <span className="h-1.5 flex-1 rounded-sm bg-[#10B981]" />
              <span className="h-2.5 flex-1 rounded-sm bg-[#10B981]" />
              <span className={cn('h-3 flex-1 rounded-sm', lowSpecPref === 'on' ? 'bg-slate-300 dark:bg-white/15' : 'bg-[#2563EB]')} />
            </div>
          </BentoTile>

          {/* TILE 5 — WIDE 2x1: WhatsApp & Alertas Sonoros */}
          <BentoTile
            id="whatsapp"
            variant="wide"
            data-testid="settings-bento-whatsapp"
            isHovered={hoveredBentoId === 'whatsapp'}
            hasAnyHovered={hoveredBentoId !== null}
            isPulsing={pulsingId === 'whatsapp'}
            onHoverChange={setHoveredBentoId}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                  Canal WhatsApp & Alarme
                </span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-black text-[#09090B] dark:text-white">
                    {phaseInfo.isLiveReady ? 'Online' : 'Pronto p/ QR'}
                  </span>
                  <span className="text-xs font-bold text-[#10B981]">
                    {getMobileNotificationPermission() === 'granted' ? 'Alertas ativos' : 'Toque para ativar som'}
                  </span>
                </div>
              </div>
              <MessageSquare className="size-5 shrink-0 text-[#10B981]" aria-hidden="true" />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {onOpenWhatsApp ? (
                <button
                  type="button"
                  onClick={onOpenWhatsApp}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                >
                  <Wifi className="size-3.5 text-[#10B981]" />
                  <span>Abrir WhatsApp</span>
                </button>
              ) : null}
              <button
                type="button"
                data-testid="settings-test-mobile-alarm-btn"
                onClick={async () => {
                  await requestMobileNotificationPermission();
                  void playNotificationSound('PURCHASE_MESSAGE_ARRIVED');
                  triggerChain(['whatsapp', 'hero-store']);
                  showToast({ type: 'success', message: 'Alarme sonoro testado!' });
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
              >
                <Bell className="size-3.5 text-[#2563EB]" />
                <span>Testar Alarme</span>
              </button>
              {onOpenPreview ? (
                <button
                  type="button"
                  onClick={onOpenPreview}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                >
                  <Eye className="size-3.5" />
                  <span>Ver Vitrine</span>
                </button>
              ) : null}
            </div>
          </BentoTile>

          {/* TILE 6 — WIDE 2x1: Segurança, Backup (.zip) & Suporte */}
          <BentoTile
            id="backup"
            variant="wide"
            data-testid="settings-bento-backup"
            isHovered={hoveredBentoId === 'backup'}
            hasAnyHovered={hoveredBentoId !== null}
            isPulsing={pulsingId === 'backup'}
            onHoverChange={setHoveredBentoId}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                  Backup SHA-256 & Segurança
                </span>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-black text-[#09090B] dark:text-white">
                    Protegida
                  </span>
                  <span className="text-xs font-bold text-[#334155] dark:text-slate-300">
                    {lastBackupInfo ? `${lastBackupInfo.sizeBytes} B salvos` : 'Snapshot instantâneo'}
                  </span>
                </div>
              </div>
              <Lock className="size-5 shrink-0 text-[#09090B] dark:text-white" aria-hidden="true" />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="settings-export-backup-zip-btn"
                disabled={exportingBackup}
                onClick={() => {
                  triggerChain(['backup', 'hero-store']);
                  void handleExportZipBackup();
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
              >
                <Download className="size-3.5 text-[#2563EB]" />
                <span>{exportingBackup ? 'Gerando...' : 'Backup (.zip)'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
              >
                <KeyRound className="size-3.5" />
                <span>Senha</span>
              </button>
              <button
                type="button"
                data-testid="settings-open-support-ticket-btn"
                onClick={() => setSupportModalOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
              >
                <LifeBuoy className="size-3.5 text-[#10B981]" />
                <span>Suporte</span>
              </button>
              <button
                type="button"
                data-testid="settings-top-logout-btn"
                onClick={() => setLogoutModalOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 text-xs font-extrabold text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300"
              >
                <LogOut className="size-3.5" />
                <span>Sair</span>
              </button>
              <button
                type="button"
                data-testid="settings-open-privacy-btn"
                onClick={() => {
                  setLegalTab('privacy');
                  setLegalModalOpen(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-extrabold text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
              >
                <ShieldCheck className="size-3.5 text-[#2563EB]" />
                <span>Privacidade &amp; Termos</span>
              </button>
              <button
                type="button"
                data-testid="settings-reset-account-btn"
                disabled={isResettingAccount}
                onClick={handleResetAccount}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-xs font-extrabold text-amber-800 hover:bg-amber-50 disabled:opacity-60 dark:border-amber-500/40 dark:bg-[#18181B] dark:text-amber-300"
              >
                <RotateCcw className="size-3.5" />
                <span>{isResettingAccount ? 'Resetando...' : 'Resetar Conta'}</span>
              </button>
              <button
                type="button"
                data-testid="settings-delete-account-btn"
                onClick={() => {
                  setDeleteConfirmText('');
                  setDeleteAccountModalOpen(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3 text-xs font-extrabold text-red-700 hover:bg-red-50 dark:border-red-500/40 dark:bg-[#18181B] dark:text-red-300"
              >
                <AlertTriangle className="size-3.5" />
                <span>Excluir Conta</span>
              </button>
            </div>
          </BentoTile>
        </BentoGrid>

        {/* Botão para expandir ajustes avançados completos (Entrega, Áreas, Restauração SHA-256, FAQ e Reset) */}
        <div className="flex justify-center pt-1">
          <button
            type="button"
            data-testid="settings-advanced-toggle"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-4 text-xs font-extrabold text-[#09090B] shadow-2xs transition hover:bg-slate-50 dark:border-white/15 dark:bg-[#222226] dark:text-white dark:hover:bg-[#2A2A2F]"
          >
            <ChevronDown className={cn('size-4 transition-transform', advancedOpen ? 'rotate-180' : '')} aria-hidden="true" />
            <span>{advancedOpen ? 'Ocultar Edição Avançada (Entrega, Backup & FAQ)' : 'Abrir Edição Avançada (Entrega, Backup & FAQ)'}</span>
          </button>
        </div>

        {advancedOpen && (
        <div className="space-y-6">
        <nav
          role="tablist"
          aria-label="Seções de Ajustes Avançados"
          className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#222226] p-1.5 sm:grid-cols-3"
        >
          {(
            [
              { id: 'store' as const, label: '1. Entrega, Horários & Pix', icon: Store },
              { id: 'credits' as const, label: '2. Créditos & Planos', icon: CreditCard },
              { id: 'backup' as const, label: '3. Restauração, FAQ & Reset', icon: ArchiveRestore },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeSettingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`settings-subtab-${tab.id}`}
                onClick={() => setActiveSettingsTab(tab.id)}
                className={cn(
                  'flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition',
                  active
                    ? 'bg-[#2563EB] text-white shadow-2xs'
                    : 'text-[#09090B] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/10',
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

      {/* ====================================================================
       * SUB-ABA 1: Dados da Loja, Entrega/Retirada & Chave Pix (max-w-2xl)
       * ================================================================== */}
      {activeSettingsTab === 'store' && (
      <form
        ref={storeFormRef}
        role="form"
        aria-label="Configurações da Loja"
        onSubmit={handleSaveStore}
        className="mx-auto max-w-2xl space-y-6"
      >
        {/* Bloco 1: Dados da Empresa */}
        <section className="rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                <Store className="size-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#0F172A]">Dados da Loja</h2>
                <p className="text-xs text-slate-500">
                  Nome, WhatsApp de pedidos, cidade/bairro e horário de funcionamento.
                </p>
              </div>
            </div>

            {onOpenExpressWizard ? (
              <ActionButton
                variant="softBlue"
                size={44}
                leftIcon={<Sparkles className="size-4" />}
                onClick={() => onOpenExpressWizard(1)}
              >
                Abrir Assistente Guiado
              </ActionButton>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-store-name"
                className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
              >
                Nome da loja *
              </label>
              <input
                id="settings-store-name"
                aria-label="Nome da loja"
                type="text"
                required
                maxLength={80}
                value={businessName}
                onChange={(e) => {
                  setBusinessName(e.target.value);
                  setSavedStoreNotice(false);
                }}
                placeholder="Ex: Atelier Bella Vista"
                className={cn(
                  'min-h-[48px] w-full rounded-xl border bg-white px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2',
                  !isNameValid
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                    : 'border-slate-300 focus:border-[#2563EB] focus:ring-[#2563EB]/20',
                )}
              />
              {!isNameValid ? (
                <p className="mt-1 text-xs font-medium text-red-600">
                  Informe pelo menos 2 letras para o nome da loja.
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="settings-store-segment"
                className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
              >
                Ramo de atividade
              </label>
              <select
                id="settings-store-segment"
                value={segment}
                onChange={(e) => setSegment(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              >
                {segment && !SEGMENT_OPTIONS.includes(segment as (typeof SEGMENT_OPTIONS)[number]) ? (
                  <option value={segment}>{segment}</option>
                ) : null}
                {SEGMENT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-store-whatsapp"
                className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
              >
                WhatsApp da loja (com DDD) *
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="settings-store-whatsapp"
                  type="tel"
                  inputMode="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(formatBrazilPhoneDisplay(e.target.value))}
                  placeholder="(11) 98765-4321"
                  className={cn(
                    'min-h-[48px] min-w-0 flex-1 rounded-xl border bg-white dark:bg-[#090D16] px-3.5 text-sm text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:ring-2',
                    !isPhoneValid
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                      : 'border-slate-300 dark:border-[#334155] focus:border-[#2563EB] focus:ring-[#2563EB]/20',
                  )}
                />
                <button
                  type="button"
                  data-testid="settings-testar-oi-btn"
                  disabled={!isPhoneValid}
                  onClick={() => {
                    const msg = encodeURIComponent(`Oi! Testando o atendimento oficial de ${cleanName || 'nossa loja'}.`);
                    window.open(`https://wa.me/${phoneE164}?text=${msg}`, '_blank', 'noopener,noreferrer');
                  }}
                  className="inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15 px-3 text-xs font-bold text-[#15803D] dark:text-emerald-300 hover:bg-emerald-100 disabled:opacity-50"
                >
                  Testar Oi
                </button>
              </div>
              {!isPhoneValid ? (
                <p className="mt-1 text-xs font-medium text-red-600">
                  Informe um celular com DDD válido (10 ou 11 dígitos).
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="settings-store-hours"
                className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
              >
                Horário de atendimento
              </label>
              <input
                id="settings-store-hours"
                type="text"
                maxLength={100}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Ex: Seg a Sáb · 09h às 19h"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="settings-store-address"
                className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#0F172A]"
              >
                <MapPin className="size-4 text-slate-500" aria-hidden="true" />
                <span>Cidade / Bairro / Endereço</span>
              </label>
              <input
                id="settings-store-address"
                type="text"
                maxLength={180}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Ex: Centro, Campinas - SP (ou endereço para retirada)"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
            </div>
          </div>

          {/* Entrega e Retirada */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
            <div className="flex items-center gap-2">
              <Truck className="size-4 text-[#2563EB]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#0F172A]">Entrega e Retirada</h3>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={deliveryEnabled}
                  onChange={(e) => setDeliveryEnabled(e.target.checked)}
                  className="size-4 accent-[#2563EB]"
                />
                <span className="text-sm font-semibold text-[#0F172A]">
                  Faço entregas (motoboy / correio)
                </span>
              </label>

              <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={pickupEnabled}
                  onChange={(e) => setPickupEnabled(e.target.checked)}
                  className="size-4 accent-[#2563EB]"
                />
                <span className="text-sm font-semibold text-[#0F172A]">
                  Cliente pode retirar no local
                </span>
              </label>
            </div>

            {!hasDeliveryMethod ? (
              <p role="alert" className="text-xs font-medium text-red-600">
                Selecione pelo menos uma opção: entrega ou retirada no local.
              </p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-4">
              <div>
                <label
                  htmlFor="settings-delivery-fee"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Taxa de entrega padrão (R$)
                </label>
                <input
                  id="settings-delivery-fee"
                  type="text"
                  inputMode="decimal"
                  disabled={!deliveryEnabled}
                  value={deliveryFeeInput}
                  onChange={(e) => setDeliveryFeeInput(e.target.value)}
                  placeholder="0,00"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F172A] disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="settings-delivery-areas"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Bairros atendidos (separados por vírgula)
                </label>
                <input
                  id="settings-delivery-areas"
                  type="text"
                  disabled={!deliveryEnabled}
                  value={deliveryAreasText}
                  onChange={(e) => setDeliveryAreasText(e.target.value)}
                  placeholder="Centro, Jardins, Zona Sul"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F172A] disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-pickup-hours"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Horário de retirada
                </label>
                <input
                  id="settings-pickup-hours"
                  type="text"
                  disabled={!pickupEnabled}
                  value={pickupHours}
                  onChange={(e) => setPickupHours(e.target.value)}
                  placeholder="Seg a Sáb · 09h às 18h"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0F172A] disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Bloco 2: Chave Pix para Recebimento */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <CreditCard className="size-5 shrink-0 text-[#09090B]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-bold text-[#0F172A]">Chave Pix para Recebimento</h2>
                <p className="text-xs text-slate-500">
                  Sua chave Pix cadastrada aqui será sugerida automaticamente aos clientes no WhatsApp quando eles finalizarem um pedido.
                </p>
              </div>
            </div>

            {isPhoneValid ? (
              <button
                type="button"
                onClick={() => setPixKey(phoneE164.replace(/^55/, ''))}
                className="min-h-[44px] rounded-xl border border-blue-200 bg-[#EFF6FF] px-3.5 text-xs font-semibold text-[#1D4ED8] transition-colors hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Usar WhatsApp como Pix
              </button>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-pix-key"
                className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
              >
                Chave Pix (CPF, CNPJ, E-mail, Celular ou Aleatória)
              </label>
              <input
                id="settings-pix-key"
                type="text"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="Informe sua chave Pix"
                className={cn(
                  'min-h-[48px] w-full rounded-xl border bg-white px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2',
                  !pixCheck.valid
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                    : 'border-slate-300 focus:border-[#2563EB] focus:ring-[#2563EB]/20',
                )}
              />
              {!pixCheck.valid ? (
                <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                  Informe uma chave Pix válida (CNPJ, CPF, E-mail ou Telefone)
                </p>
              ) : null}
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-semibold text-[#0F172A]">
                Desconto à vista no Pix
              </span>
              <div className="flex flex-wrap gap-2">
                {PIX_DISCOUNT_PRESETS.map((pct) => {
                  const selected = pixDiscountPercent === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setPixDiscountPercent(pct)}
                      className={cn(
                        'min-h-[44px] rounded-xl border px-4 text-sm font-semibold transition-colors',
                        selected
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                      )}
                    >
                      {pct === 0 ? 'Sem desconto' : `${pct}% OFF`}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap gap-2">
              {onOpenWhatsApp ? (
                <ActionButton
                  variant="secondary"
                  size={44}
                  leftIcon={<MessageSquare className="size-4" />}
                  onClick={onOpenWhatsApp}
                >
                  Gerenciar WhatsApp
                </ActionButton>
              ) : null}
              {onOpenPreview ? (
                <ActionButton
                  variant="secondary"
                  size={44}
                  leftIcon={<Eye className="size-4" />}
                  onClick={onOpenPreview}
                >
                  Ver Vitrine
                </ActionButton>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto sm:justify-end">
              {savedStoreNotice ? (
                <span className="text-xs font-semibold text-emerald-700">Nome salvo.</span>
              ) : null}
              <ActionButton
                type="submit"
                variant="primary"
                size={46}
                aria-label="Salvar Dados da Loja · Salvar nome"
                disabled={!canSaveStore}
                isLoading={isSaving}
                loadingText="Salvando..."
                leftIcon={<Save className="size-[17px]" />}
                className="w-full sm:w-auto sm:min-w-[220px]"
              >
                Salvar Dados da Loja
              </ActionButton>
            </div>
          </div>
        </section>
      </form>
      )}

      {/* ====================================================================
       * SUB-ABA 2: Desktop Windows (.exe) & Diagnóstico Técnico Sanitizado
       * ================================================================== */}
      {activeSettingsTab === 'desktop' && (
        <section
          data-testid="settings-panel-desktop"
          className="mx-auto max-w-2xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-6 shadow-xs space-y-5"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-[#1E293B] pb-4">
            <Monitor className="size-5 shrink-0 text-[#09090B] dark:text-[#F8FAFC]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F8FAFC]">Preferências do App Windows (.exe)</h2>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                Controle bandeja do sistema, toques de alerta e avisos preventivos por e-mail.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {[
              {
                id: 'minimize-tray',
                label: 'Minimizar para bandeja do Windows ao fechar (Sofia continua respondendo)',
                checked: minimizeToTray,
                onChange: setMinimizeToTray,
              },
              {
                id: 'sound-order',
                label: 'Tocar alerta suave quando um novo pedido chegar no WhatsApp',
                checked: soundNewOrder,
                onChange: setSoundNewOrder,
              },
              {
                id: 'sound-human',
                label: 'Som prioritário (#FF2E54) quando cliente pedir atendimento humano',
                checked: soundHumanAlert,
                onChange: setSoundHumanAlert,
              },
              {
                id: 'email-low-credits',
                label: 'Avisar por e-mail quando saldo cair abaixo de 15 créditos (no máximo 1 aviso por dia)',
                checked: lowCreditEmailAlert,
                onChange: setLowCreditEmailAlert,
              },
              {
                id: 'email-offline',
                label: 'Avisar por e-mail se o App Windows (.exe) ficar offline por mais de 1 hora',
                checked: offlineEmailAlert,
                onChange: setOfflineEmailAlert,
              },
            ].map((pref) => (
              <label
                key={pref.id}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#090D16] px-4 py-3"
              >
                <span className="text-xs sm:text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">{pref.label}</span>
                <input
                  type="checkbox"
                  checked={pref.checked}
                  onChange={(e) => pref.onChange(e.target.checked)}
                  className="size-4 accent-[#2563EB]"
                />
              </label>
            ))}
          </div>

          <div className="flex justify-end">
            <ActionButton
              variant="primary"
              size={44}
              isLoading={savingDesktopPrefs}
              loadingText="Salvando..."
              leftIcon={<Save className="size-4" />}
              data-testid="settings-save-desktop-prefs-btn"
              onClick={() => void handleSaveDesktopPrefs()}
            >
              Salvar Preferências Desktop
            </ActionButton>
          </div>

          {/* Rodapé elevado --cg-surface-elevated com versão tabular-nums + Diagnóstico sanitizado */}
          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface-elevated)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-[#0F172A] dark:text-[#F8FAFC]">Diagnóstico do Terminal Desktop</p>
              <p className="cg-tabular text-slate-600 dark:text-[#94A3B8]">
                Versão: 1.0.0 · Canal: {phaseInfo.labelPT} · Sem exposição de tokens JWT
              </p>
            </div>
            <ActionButton
              variant={copiedDiagnostic ? 'success' : 'secondary'}
              size={44}
              data-testid="settings-copy-diagnostic-btn"
              leftIcon={copiedDiagnostic ? <Check className="size-4" /> : <Copy className="size-4" />}
              onClick={() => void handleCopyDiagnostic()}
            >
              {copiedDiagnostic ? 'Diagnóstico Copiado!' : 'Copiar Diagnóstico Técnico'}
            </ActionButton>
          </div>
        </section>
      )}

      {/* ====================================================================
       * SUB-ABA 3: Créditos & Planos (Atalho direto CheckoutPlansView)
       * ================================================================== */}
      {activeSettingsTab === 'credits' && (
        <section
          data-testid="settings-panel-credits"
          className="mx-auto max-w-2xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CreditCard className="size-5 shrink-0 text-[#09090B] dark:text-[#F8FAFC]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F8FAFC]">Saldo de Créditos & Recarga</h2>
                <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                  Simule sua necessidade mensal e acompanhe o extrato completo por operação.
                </p>
              </div>
            </div>
            {creditBalanceSnapshot !== null && (
              <span className="cg-tabular rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15 px-3.5 py-1.5 text-sm font-extrabold text-[#15803D] dark:text-emerald-300">
                {creditBalanceSnapshot.toLocaleString('pt-BR')} cr disponíveis
              </span>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#090D16] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-slate-600 dark:text-[#CBD5E1] space-y-1">
              <p className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Pacotes avulsos sem assinatura mensal</p>
              <p className="cg-tabular">A partir de R$ 9,90 (100 cr) · Melhor custo R$ 100,00 (2.500 cr = R$ 0,04/cr).</p>
            </div>
            <ActionButton
              variant="success"
              size={44}
              data-testid="settings-open-checkout-btn"
              leftIcon={<CreditCard className="size-4" />}
              onClick={() => window.dispatchEvent(new CustomEvent('companygen:open-checkout'))}
            >
              Abrir Planos & Simulador
            </ActionButton>
          </div>
        </section>
      )}

      {/* ====================================================================
       * SUB-ABA 4: Segurança & Backup Completo (.zip SHA-256)
       * ================================================================== */}
      {activeSettingsTab === 'backup' && (
      <div className="mx-auto max-w-2xl space-y-6">
        <section
          data-testid="settings-panel-backup"
          className="rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-[#1E293B] pb-4">
            <ArchiveRestore className="size-5 shrink-0 text-[#09090B] dark:text-[#F8FAFC]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F8FAFC]">Backup e Restauração dos Dados (.zip)</h2>
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                Cópia de segurança interna (catálogo, respostas rápidas e configurações). Para baixar o site HTML estático pronto para hospedar, use &ldquo;Baixar Loja (.ZIP)&rdquo; em Minha Loja.
              </p>
            </div>
          </div>

          <input
            ref={backupFileInputRef}
            type="file"
            accept=".zip,application/zip"
            data-testid="settings-restore-file-input"
            className="sr-only"
            onChange={(e) => void handleRestoreZipFile(e.target.files)}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ActionButton
              variant="primary"
              size={46}
              isLoading={exportingBackup}
              loadingText="Empacotando..."
              leftIcon={<Download className="size-4" />}
              data-testid="settings-export-backup-zip-btn"
              onClick={() => void handleExportZipBackup()}
            >
              Baixar Backup Completo (.zip)
            </ActionButton>

            <ActionButton
              variant="secondary"
              size={46}
              isLoading={restoringBackup}
              loadingText="Validando SHA-256..."
              leftIcon={<Upload className="size-4" />}
              data-testid="settings-restore-backup-zip-btn"
              onClick={() => backupFileInputRef.current?.click()}
            >
              Restaurar Snapshot
            </ActionButton>
          </div>

          {lastBackupInfo && (
            <p className="cg-tabular text-xs font-medium text-emerald-700 dark:text-emerald-300">
              Último pacote gerado ({lastBackupInfo.sizeBytes} bytes) · SHA-256: {lastBackupInfo.sha256.slice(0, 16)}…
            </p>
          )}

          {restoreError && (
            <div data-testid="settings-restore-error-alert">
              <HumanErrorCard
                status={400}
                fallbackMessage={restoreError}
                actionLabel="Fechar aviso"
                onAction={() => setRestoreError('')}
              />
            </div>
          )}
        </section>

      {/* Modo Desempenho (PC Leve / Baixa RAM / Windows 32-bit) */}
      <section
        data-testid="settings-low-spec-section"
        className="rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-5 shadow-xs sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-[#0F172A]">
              <Monitor className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Modo Desempenho (PC Leve)</h2>
              <p className="text-xs text-slate-500">
                Desativa efeitos pesados de desfoque e animações para computadores com pouca memória RAM ou Windows 32-bit.
              </p>
            </div>
          </div>
          {isHardwareLowSpec ? (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              Hardware compacto detectado
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              {
                id: 'auto' as const,
                title: 'Automático',
                desc: isHardwareLowSpec ? 'Ativo no seu PC' : 'Normal no seu PC',
              },
              {
                id: 'on' as const,
                title: 'Sempre Leve',
                desc: 'Máxima fluidez e menos RAM',
              },
              {
                id: 'off' as const,
                title: 'Padrão Visual',
                desc: 'Efeitos e transições completas',
              },
            ] as const
          ).map((opt) => {
            const active = lowSpecPref === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`settings-low-spec-${opt.id}`}
                onClick={() => {
                  setLowSpecPref(opt.id);
                  const activeNow = setLowSpecPreference(opt.id);
                  showToast({
                    type: 'success',
                    message: activeNow
                      ? 'Modo PC Leve ativado! Interface otimizada para máxima velocidade.'
                      : 'Modo visual padrão restaurado.',
                    durationMs: 2600,
                  });
                }}
                className={cn(
                  'flex flex-col items-start rounded-xl border p-3 text-left transition',
                  active
                    ? 'border-[#0F172A] bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-[#0F172A] hover:bg-slate-50',
                )}
              >
                <span className="text-xs font-bold">{opt.title}</span>
                <span className={cn('mt-0.5 text-[11px]', active ? 'text-slate-300' : 'text-slate-500')}>
                  {opt.desc}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Notificações no Celular & Alarme Persistente (sem depender do WhatsApp) */}
      <section
        data-testid="settings-mobile-alerts-card"
        className="rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-5 shadow-xs sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
              Alertas no Celular &amp; Alarme de Pedidos (Funciona sem WhatsApp logado)
            </h2>
            <p className="text-xs text-slate-500">
              Dispara sirene a cada 4s, vibração e notificação na barra do celular quando chegar pedido da vitrine mesmo sem conectar o WhatsApp.
            </p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
            Status: {getMobileNotificationPermission() === 'granted' ? 'Ativo no aparelho ✓' : 'Aguardando permissão'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <ActionButton
            variant="secondary"
            size={44}
            onClick={async () => {
              const perm = await requestMobileNotificationPermission();
              showToast({
                type: perm === 'granted' ? 'success' : 'amber',
                message:
                  perm === 'granted'
                    ? 'Notificações no celular ativadas! Agora pedidos tocam e vibram mesmo em segundo plano.'
                    : 'Permissão bloqueada pelo navegador. Libere notificações nas configurações do site no celular.',
              });
            }}
          >
            Ativar Notificações no Celular
          </ActionButton>
          <ActionButton
            variant="primary"
            size={44}
            data-testid="settings-test-mobile-alarm-btn"
            onClick={async () => {
              await requestMobileNotificationPermission();
              void playNotificationSound('PURCHASE_MESSAGE_ARRIVED');
              const res = await authenticatedFetch('/api/whatsapp/events/test-alarm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ level: 'PURCHASE_MESSAGE_ARRIVED' }),
              }).catch(() => null);
              showToast({
                type: res?.ok ? 'success' : 'amber',
                message: res?.ok
                  ? 'Alarme disparado! Se o alerta apareceu e tocou, já funciona no seu aparelho.'
                  : 'Teste sonoro local executado.',
              });
            }}
          >
            Testar Alarme Agora (Sem WPP)
          </ActionButton>
        </div>
      </section>

      {/* Segurança da Conta (Alterar Senha & Logout Seguro) */}
      <section className="rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-[var(--cg-surface)] p-5 shadow-xs sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <div className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-[#0F172A]">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Segurança da Conta</h2>
            <p className="text-xs text-slate-500">
              {ownerEmail ? `Conectado como ${ownerEmail}` : 'Gerencie sua senha e acesso ao painel.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <ActionButton
            variant="secondary"
            size={44}
            leftIcon={<KeyRound className="size-4" />}
            onClick={() => setPasswordModalOpen(true)}
          >
            Alterar Senha
          </ActionButton>

          <ActionButton
            variant="danger"
            size={44}
            leftIcon={<LogOut className="size-4" />}
            onClick={() => setLogoutModalOpen(true)}
          >
            Sair da Conta
          </ActionButton>
        </div>
      </section>

      {/* ====================================================================
       * TELA 32: Central de Ajuda & Suporte (100% Offline-Capable)
       * ================================================================== */}
      <section
        aria-label="Central de Ajuda e Suporte"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
              <LifeBuoy className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Central de Ajuda e Suporte</h2>
              <p className="text-xs text-slate-500">
                Guia prático disponível a qualquer momento, mesmo se você estiver sem internet.
              </p>
            </div>
          </div>

          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold',
              isOnline
                ? 'border-emerald-200 bg-emerald-50 text-[#16A34A]'
                : 'border-amber-200 bg-amber-50 text-amber-800',
            )}
          >
            {isOnline ? (
              <Wifi className="size-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="size-3.5" aria-hidden="true" />
            )}
            <span>{isOnline ? 'Guia Offline + Online Ativo' : 'Modo Offline — Guia Disponível'}</span>
          </span>
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={helpSearch}
              onChange={(e) => setHelpSearch(e.target.value)}
              placeholder="Buscar dúvida (ex: Pix, QR Code, entrega, catálogo)..."
              aria-label="Buscar na Central de Ajuda"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pr-3.5 pl-10 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'Tudo'],
                ['store', 'Minha Loja'],
                ['whatsapp', 'WhatsApp'],
                ['orders', 'Pedidos & Pix'],
              ] as const
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setHelpCategory(cat)}
                className={cn(
                  'min-h-[44px] rounded-xl border px-3.5 text-xs font-semibold transition-colors',
                  helpCategory === cat
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* FAQ Accordion */}
        <div className="space-y-2.5">
          {filteredFaqs.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-600">
              Nenhuma dúvida encontrada para “{helpSearch}”.{' '}
              <button
                type="button"
                onClick={() => {
                  setHelpSearch('');
                  setHelpCategory('all');
                }}
                className="font-semibold text-[#2563EB] underline underline-offset-4"
              >
                Limpar busca
              </button>
            </div>
          ) : (
            filteredFaqs.map((item) => {
              const expanded = Boolean(openFaqIds[item.id]);
              return (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/50"
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggleFaq(item.id)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-[#0F172A] hover:bg-slate-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={cn(
                        'size-4 shrink-0 text-slate-500 transition-transform duration-200',
                        expanded && 'rotate-180',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                  {expanded ? (
                    <div className="border-t border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-600 space-y-2">
                      <p className="leading-relaxed text-[#0F172A]">{item.answer}</p>
                      <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
                        {item.steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {/* Support Actions */}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
          <ActionButton
            variant="primary"
            size={44}
            data-testid="settings-open-support-ticket-btn"
            leftIcon={<LifeBuoy className="size-4" />}
            onClick={() => setSupportModalOpen(true)}
          >
            Reportar Problema / Suporte
          </ActionButton>

          <ActionButton
            variant="softBlue"
            size={44}
            leftIcon={<CreditCard className="size-4" />}
            onClick={() => {
              try {
                const url = new URL(window.location.href);
                url.searchParams.set('route', 'checkout');
                url.searchParams.set('tab', 'ledger');
                window.history.pushState({}, '', url.toString());
              } catch {}
              window.dispatchEvent(new CustomEvent('companygen:open-checkout'));
            }}
          >
            Extrato & Consumo de Créditos
          </ActionButton>

          <ActionButton
            variant={copiedDiagnostic ? 'success' : 'secondary'}
            size={44}
            leftIcon={copiedDiagnostic ? <Check className="size-4" /> : <Copy className="size-4" />}
            onClick={() => void handleCopyDiagnostic()}
          >
            {copiedDiagnostic ? 'Resumo Copiado!' : 'Copiar Resumo para Suporte'}
          </ActionButton>

          {onOpenWelcome ? (
            <ActionButton
              variant="secondary"
              size={44}
              leftIcon={<Sparkles className="size-4 text-[#2563EB]" />}
              onClick={onOpenWelcome}
            >
              Rever Boas-vindas da Loja
            </ActionButton>
          ) : null}

          {onOpenHelp ? (
            <ActionButton
              variant="softBlue"
              size={44}
              leftIcon={<HelpCircle className="size-4" />}
              onClick={() => onOpenHelp('general')}
            >
              Guia Rápido Passo a Passo
            </ActionButton>
          ) : null}
        </div>
      </section>

      {/* ====================================================================
       * TELA 31: Resetar Dados / Loja (Dupla Confirmação)
       * ================================================================== */}
      <section
        aria-label="Reiniciar dados da loja"
        className="rounded-2xl border border-red-200 bg-red-50/40 p-5 sm:p-6 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-[#DC2626]">
              <RotateCcw className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Resetar Dados da Loja</h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Apaga configurações da loja, catálogo atual e despublica a vitrine para recomeçar do zero.
              </p>
            </div>
          </div>

          <ActionButton
            variant="danger"
            size={44}
            leftIcon={<RotateCcw className="size-4" />}
            onClick={() => {
              setResetConfirmText('');
              setResetStep1Open(true);
            }}
            data-testid="settings-open-reset-btn"
          >
            Resetar Dados da Loja
          </ActionButton>
        </div>
      </section>
      </div>
      )}
      </div>
      )}

      {/* ====================================================================
       * TELA 31 — Confirmação 1 de 2 (alertdialog + initialFocus="cancel")
       * ================================================================== */}
      <ModalContainer
        open={resetStep1Open}
        onOpenChange={setResetStep1Open}
        role="alertdialog"
        initialFocus="cancel"
        cancelRef={resetStep1CancelRef}
        maxWidth="sm"
        mobileHeight="auto"
        title={
          <span className="flex items-center gap-2 text-[#0F172A]">
            <AlertTriangle className="size-5 text-[#EF4444]" aria-hidden="true" />
            <span>Resetar dados da sua loja?</span>
          </span>
        }
        description="Esta ação limpa os dados comerciais e produtos configurados para você recomeçar do zero."
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <ActionButton
              ref={resetStep1CancelRef}
              data-modal-cancel="true"
              variant="secondary"
              size={44}
              onClick={() => setResetStep1Open(false)}
            >
              Cancelar e Manter Loja
            </ActionButton>
            <ActionButton
              variant="danger"
              size={44}
              onClick={() => {
                setResetStep1Open(false);
                setResetConfirmText('');
                setResetStep2Open(true);
              }}
            >
              Continuar para Confirmação
            </ActionButton>
          </div>
        }
      >
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm leading-relaxed text-amber-950">
          Sua vitrine ficará fora do ar até que você conclua a nova configuração inicial. Pedidos já registrados permanecem no histórico.
        </div>
      </ModalContainer>

      {/* ====================================================================
       * TELA 31 — Confirmação 2 de 2 (Dupla confirmação alertdialog + initialFocus="cancel")
       * ================================================================== */}
      <ModalContainer
        open={resetStep2Open}
        onOpenChange={(next) => {
          if (!isResetting) setResetStep2Open(next);
        }}
        role="alertdialog"
        initialFocus="cancel"
        cancelRef={resetStep2CancelRef}
        preventCloseWhileSubmitting={isResetting}
        maxWidth="sm"
        mobileHeight="auto"
        title={
          <span className="flex items-center gap-2 text-[#0F172A]">
            <AlertTriangle className="size-5 text-[#EF4444]" aria-hidden="true" />
            <span>Confirmação final de reset</span>
          </span>
        }
        description="Digite RESETAR abaixo para confirmar que deseja limpar os dados atuais da loja."
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <ActionButton
              ref={resetStep2CancelRef}
              data-modal-cancel="true"
              variant="secondary"
              size={44}
              disabled={isResetting}
              onClick={() => setResetStep2Open(false)}
            >
              Cancelar, Não Resetar
            </ActionButton>
            <ActionButton
              variant="danger"
              size={44}
              disabled={!isResetWordMatch}
              isLoading={isResetting}
              loadingText="Resetando..."
              onClick={() => void handleExecuteStoreReset()}
            >
              Confirmar Reset da Loja
            </ActionButton>
          </div>
        }
      >
        <div className="space-y-3">
          <label
            htmlFor="reset-confirm-input"
            className="block text-sm font-semibold text-[#0F172A]"
          >
            Escreva <span className="font-mono text-[#DC2626]">RESETAR</span> para liberar
          </label>
          <input
            id="reset-confirm-input"
            type="text"
            autoComplete="off"
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder="Digite RESETAR"
            className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-[#0F172A] focus:border-[#EF4444] focus:outline-none focus:ring-2 focus:ring-red-200"
          />
        </div>
      </ModalContainer>

      {/* ====================================================================
       * Modal Alterar Senha
       * ================================================================== */}
      <ModalContainer
        open={passwordModalOpen}
        onOpenChange={(next) => {
          if (!isUpdatingPassword) setPasswordModalOpen(next);
        }}
        role="dialog"
        maxWidth="sm"
        mobileHeight="85%"
        preventCloseWhileSubmitting={isUpdatingPassword}
        title="Alterar Senha"
        description="Atualize a senha de acesso ao painel da sua loja."
        footer={
          <ActionButton
            type="submit"
            form="settings-change-password-form"
            variant="primary"
            size={44}
            fullWidth
            disabled={!canSubmitPassword}
            isLoading={isUpdatingPassword}
            loadingText="Atualizando..."
            rightIcon={<Check className="size-[17px]" />}
          >
            Confirmar Nova Senha
          </ActionButton>
        }
      >
        <form
          id="settings-change-password-form"
          onSubmit={handleSubmitPassword}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor="pwd-current"
              className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
            >
              Senha Atual
            </label>
            <div className="relative">
              <input
                id="pwd-current"
                type={showCurrentPwd ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white pr-12 pl-3.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
              <button
                type="button"
                aria-label={showCurrentPwd ? 'Ocultar senha atual' : 'Mostrar senha atual'}
                onClick={() => setShowCurrentPwd((v) => !v)}
                className="absolute top-1/2 right-1 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                {showCurrentPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="pwd-new"
              className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
            >
              Nova Senha (Mínimo 6 caracteres)
            </label>
            <div className="relative">
              <input
                id="pwd-new"
                type={showNewPwd ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white pr-12 pl-3.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
              />
              <button
                type="button"
                aria-label={showNewPwd ? 'Ocultar nova senha' : 'Mostrar nova senha'}
                onClick={() => setShowNewPwd((v) => !v)}
                className="absolute top-1/2 right-1 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                {showNewPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>

            <div className="mt-2 space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={cn(
                    'h-full transition-all duration-200',
                    passwordStrength.barClass,
                    passwordStrength.widthClass,
                  )}
                />
              </div>
              <p className="text-xs font-medium text-slate-600">{passwordStrength.label}</p>
            </div>
          </div>

          <div>
            <label
              htmlFor="pwd-confirm"
              className="mb-1.5 block text-sm font-semibold text-[#0F172A]"
            >
              Confirmar Nova Senha
            </label>
            <div className="relative">
              <input
                id="pwd-confirm"
                type={showConfirmPwd ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={cn(
                  'min-h-[48px] w-full rounded-xl border bg-white pr-12 pl-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2',
                  passwordsMismatch
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                    : 'border-slate-300 focus:border-[#2563EB] focus:ring-[#2563EB]/20',
                )}
              />
              <button
                type="button"
                aria-label={showConfirmPwd ? 'Ocultar confirmação' : 'Mostrar confirmação'}
                onClick={() => setShowConfirmPwd((v) => !v)}
                className="absolute top-1/2 right-1 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                {showConfirmPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {passwordsMismatch ? (
              <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                As novas senhas não coincidem
              </p>
            ) : null}
          </div>
        </form>
      </ModalContainer>

      {/* ====================================================================
       * Modal Confirmar Saída / Logout (alertdialog + initialFocus="cancel")
       * ================================================================== */}
      <ModalContainer
        open={logoutModalOpen}
        onOpenChange={setLogoutModalOpen}
        role="alertdialog"
        initialFocus="cancel"
        cancelRef={logoutCancelRef}
        maxWidth="md"
        mobileHeight="auto"
        title="Deseja Sair da Sua Loja?"
        description="Você poderá entrar novamente a qualquer momento com seu e-mail e senha."
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:flex-wrap sm:justify-end">
            <ActionButton
              ref={logoutCancelRef}
              data-modal-cancel="true"
              variant="secondary"
              size={44}
              onClick={() => setLogoutModalOpen(false)}
            >
              Continuar no Painel
            </ActionButton>
            <ActionButton
              variant="danger"
              size={44}
              leftIcon={<LogOut className="size-4" />}
              onClick={handleConfirmLogout}
            >
              Sim, Sair da Conta Agora
            </ActionButton>
          </div>
        }
      >
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-sm leading-relaxed text-emerald-950">
          Sua loja online continua no ar recebendo pedidos de clientes normalmente.
        </div>
      </ModalContainer>

      <SupportTicketModal
        open={supportModalOpen}
        onOpenChange={setSupportModalOpen}
        userId={owner}
        storeName={profile.business?.name}
      />
      <LegalDocumentsModal
        open={legalModalOpen}
        initialTab={legalTab}
        onOpenChange={setLegalModalOpen}
      />
      <ModalContainer
        open={deleteAccountModalOpen}
        onOpenChange={setDeleteAccountModalOpen}
        role="alertdialog"
        maxWidth="md"
        mobileHeight="auto"
        preventCloseWhileSubmitting={isDeletingAccount}
        title="Excluir Conta e Dados Definitivamente (LGPD)"
        description="Esta ação remove sua conta, vitrine, catálogo e histórico local/nuvem de forma irreversível."
        footer={
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <ActionButton
              variant="secondary"
              size={44}
              disabled={isDeletingAccount}
              onClick={() => setDeleteAccountModalOpen(false)}
            >
              Cancelar
            </ActionButton>
            <ActionButton
              variant="danger"
              size={44}
              data-testid="confirm-delete-account-btn"
              disabled={deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR' || isDeletingAccount}
              isLoading={isDeletingAccount}
              loadingText="Excluindo..."
              onClick={async () => {
                setIsDeletingAccount(true);
                try {
                  const res = await authenticatedFetch(
                    '/api/account/delete',
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ confirm: 'EXCLUIR' }),
                    },
                    owner,
                  );
                  if (!res.ok) throw new Error('Falha ao excluir conta');
                  setDeleteAccountModalOpen(false);
                  showToast({
                    type: 'neutral',
                    message: 'Conta e dados removidos definitivamente.',
                    durationMs: 3500,
                  });
                  await handleConfirmLogout();
                } catch {
                  showToast({
                    type: 'error',
                    message: 'Não foi possível concluir a exclusão agora. Tente novamente.',
                  });
                } finally {
                  setIsDeletingAccount(false);
                }
              }}
            >
              Confirmar Exclusão Permanente
            </ActionButton>
          </div>
        }
      >
        <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
          <p>
            Antes de prosseguir, você pode exportar uma cópia em <strong>Backup (.zip)</strong>. Registros fiscais obrigatórios por lei podem ser mantidos pelo prazo legal mínimo.
          </p>
          <div>
            <label htmlFor="delete-account-confirm" className="mb-1 block font-bold text-slate-900 dark:text-white">
              Digite <code>EXCLUIR</code> para confirmar:
            </label>
            <input
              id="delete-account-confirm"
              data-testid="delete-account-confirm-input"
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="EXCLUIR"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-white/15 dark:bg-[#18181B] dark:text-white"
            />
          </div>
        </div>
      </ModalContainer>
      </div>
    </div>
  );
}
