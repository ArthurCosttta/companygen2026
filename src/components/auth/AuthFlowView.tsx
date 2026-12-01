import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Monitor,
  Moon,
  Sun,
  Terminal,
} from 'lucide-react';
import { ActionButton, ModalContainer, useToast } from '@/components/ui';
import { LegalDocumentsModal, type LegalTabId } from '@/components/legal/LegalDocumentsModal';
import { PENDING_GUEST_CLAIM_KEY } from '@/components/auth/GuestClaimEmailModal';
import { saveLocalShowcaseSession, supabase } from '@/services/supabase-client';
import { resolveBrandedAppOrigin } from '@/components/views/storefront/storefront-utils';
import { normalizeInviteCodeInput } from '@/utils/inviteCode';
import { getBrandHorizontalLogo, toggleDocumentTheme, useDocumentDarkMode } from '@/utils/themeLogos';

const SIGNUP_DRAFT_KEY = 'cg_signup_draft_v1';

interface SignupDraft {
  companyName: string;
  email: string;
}

function readSignupDraft(): SignupDraft {
  if (typeof window === 'undefined') return { companyName: '', email: '' };
  try {
    const raw = window.sessionStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!raw) return { companyName: '', email: '' };
    const parsed = JSON.parse(raw) as Partial<SignupDraft>;
    return {
      companyName: typeof parsed.companyName === 'string' ? parsed.companyName : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
    };
  } catch {
    return { companyName: '', email: '' };
  }
}

export function AuthFlowView() {
  const { showToast } = useToast();
  const isDark = useDocumentDarkMode();
  const initialDraft = readSignupDraft();
  const [validatedInvite] = useState<{ code: string; credits: number } | null>(() => {
    try {
      const raw = sessionStorage.getItem('cg_validated_invite');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { code?: string; credits?: number };
      if (parsed && typeof parsed.code === 'string' && parsed.code.trim()) {
        return { code: parsed.code.trim(), credits: Number(parsed.credits) || 100 };
      }
      return null;
    } catch {
      return null;
    }
  });

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [companyName, setCompanyName] = useState(initialDraft.companyName);
  const [activationCode, setActivationCode] = useState(validatedInvite?.code || '');
  const [codeBusy, setCodeBusy] = useState(false);
  const [email, setEmail] = useState(initialDraft.email);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [feedback, setFeedback] = useState<{ error: boolean; duplicate?: boolean; message: string } | null>(null);

  // TELA 03: Modal Recuperar Senha
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTabId>('privacy');
  const [cmdCopied, setCmdCopied] = useState(false);

  const publicOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://companygen-app.web.app';
  const windowsCmdInstallCommand = `curl -fL "${publicOrigin}/api/desktop/download?os=win" -o "%TEMP%\\CompanyGen-Setup.exe" && start "" "%TEMP%\\CompanyGen-Setup.exe"`;

  async function handleCopyCmdInstall() {
    try {
      await navigator.clipboard.writeText(windowsCmdInstallCommand);
      setCmdCopied(true);
      showToast({
        type: 'success',
        message: 'Comando CMD copiado! Cole no Prompt de Comando (Win + R -> cmd).',
        durationMs: 3200,
      });
      window.setTimeout(() => setCmdCopied(false), 2500);
    } catch {
      showToast({
        type: 'error',
        message: 'Copie o comando manualmente na caixa ou baixe o script .cmd.',
        durationMs: 3500,
      });
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(
        SIGNUP_DRAFT_KEY,
        JSON.stringify({ companyName, email }),
      );
    } catch {
      // Ignore sessionStorage errors
    }
  }, [companyName, email]);

  const isCoolingDown = Date.now() < cooldownUntil;
  const isLoginBlocked = email.trim().length === 0 || password.length === 0 || isCoolingDown;
  const isSignupBlocked =
    companyName.trim().length < 2 || !email.includes('@') || password.length < 6 || !termsAccepted;

  async function handleEnterWithActivationCode() {
    if (busy || codeBusy) return;
    const cleanCode = normalizeInviteCodeInput(activationCode).trim();
    if (!/^AI10-[A-Z0-9]{3,5}-[A-Z0-9]{3,5}$/i.test(cleanCode)) {
      const el = typeof document !== 'undefined' ? document.getElementById('auth-activation-code') : null;
      el?.focus();
      setFeedback({
        error: true,
        message: 'Digite o código de ativação completo acima no formato AI10-XXXX-XXXX para entrar sem senha.',
      });
      return;
    }

    setCodeBusy(true);
    setFeedback(null);
    try {
      const valRes = await fetch('/api/access/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanCode }),
      });
      const valData = await valRes.json().catch(() => null);
      if (!valRes.ok || !valData?.valid) {
        setFeedback({
          error: true,
          message: valData?.error || 'Código de acesso inválido, expirado ou já vinculado a um e-mail.',
        });
        return;
      }

      const startRes = await fetch('/api/access/guest-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanCode }),
      });
      const guestData = await startRes.json().catch(() => null);
      if (!startRes.ok || !guestData?.ok || !guestData?.token) {
        setFeedback({
          error: true,
          message: guestData?.error || 'Não foi possível entrar com este código agora.',
        });
        return;
      }

      saveLocalShowcaseSession({
        token: guestData.token,
        user: guestData.user,
        code: cleanCode,
        credits: Number(guestData.balance ?? guestData.credits) || 0,
        balance: Number(guestData.balance ?? guestData.credits) || 0,
        savedAt: new Date().toISOString(),
      });
      showToast({
        type: 'success',
        message: guestData.resumed
          ? `Código ${cleanCode} reaberto! Você pode vincular seu e-mail no topo a qualquer momento.`
          : `Código ${cleanCode} ativado! Monte sua loja agora e vincule seu e-mail quando quiser.`,
        durationMs: 4000,
      });
    } catch {
      setFeedback({
        error: true,
        message: 'Erro de conexão ao validar o código de ativação.',
      });
    } finally {
      setCodeBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || isCoolingDown) return;

    const cleanActivation = normalizeInviteCodeInput(activationCode).trim();
    if (/^AI10-[A-Z0-9]{3,5}-[A-Z0-9]{3,5}$/i.test(cleanActivation)) {
      try {
        const valRes = await fetch('/api/access/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: cleanActivation, dryRun: true }),
        });
        const valJson = await valRes.json().catch(() => null);
        if (valRes.ok && valJson?.valid) {
          if (valJson.claimedWithoutEmail) {
            const gs = await fetch('/api/access/guest-start', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code: cleanActivation }),
            }).then((r) => r.json()).catch(() => null);
            if (gs?.token) {
              const pending = JSON.stringify({
                guestToken: gs.token,
                code: cleanActivation,
                email: email.trim().toLowerCase(),
                savedAt: new Date().toISOString(),
              });
              localStorage.setItem(PENDING_GUEST_CLAIM_KEY, pending);
              sessionStorage.setItem(PENDING_GUEST_CLAIM_KEY, pending);
            }
          } else {
            sessionStorage.setItem(
              'cg_validated_invite',
              JSON.stringify({
                code: cleanActivation,
                credits: Number(valJson.credits) || 100,
                validatedAt: new Date().toISOString(),
              }),
            );
          }
        }
      } catch {}
    }

    setBusy(true);
    setFeedback(null);
    try {
      const cleanEmail = email.trim();
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;

        setFailedAttempts(0);
        showToast({
          type: 'success',
          message: 'Login confirmado! Carregando seu espaço...',
          durationMs: 1500,
        });
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(15);
          } catch {
            // Ignore vibration failures
          }
        }
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            company_name: companyName.trim(),
            terms_accepted_at: new Date().toISOString(),
            terms_version: '2026-11-26',
          },
        },
      });
      if (error) {
        const msg = (error.message || '').toLowerCase();
        if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
          setFeedback({
            error: true,
            duplicate: true,
            message: 'Este e-mail já possui uma loja cadastrada.',
          });
          return;
        }
        throw error;
      }

      try {
        window.sessionStorage.removeItem(SIGNUP_DRAFT_KEY);
      } catch {
        // Ignore sessionStorage errors
      }
      showToast({
        type: 'success',
        message: 'Conta criada com sucesso! Vamos configurar sua loja...',
        durationMs: 2000,
      });
      if (!data.session) {
        setFeedback({
          error: false,
          message: 'Conta criada! Confira seu e-mail para confirmar o acesso.',
        });
      }
    } catch {
      const nextFails = failedAttempts + 1;
      setFailedAttempts(nextFails);
      if (mode === 'login' && nextFails >= 3) {
        setCooldownUntil(Date.now() + 3000);
        window.setTimeout(() => setCooldownUntil(0), 3100);
      }
      const message =
        mode === 'login'
          ? 'E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.'
          : 'Falha de conexão com o servidor. Seus dados continuam preenchidos, tente novamente.';
      setFeedback({ error: true, message });
      showToast({ type: 'error', message, durationMs: 3500 });
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanEmail = resetEmail.trim();
    if (resetBusy || !cleanEmail.includes('@')) return;

    setResetBusy(true);
    setResetMessage('');
    try {
      const origin = resolveBrandedAppOrigin();
      await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo:
          typeof window !== 'undefined'
            ? (origin || window.location.origin) + window.location.pathname
            : undefined,
      });
    } catch {
      // Keep neutral security message against account enumeration
    } finally {
      setResetBusy(false);
      setResetMessage(
        'Se o e-mail existir em nossa base, as instruções foram enviadas.',
      );
      showToast({
        type: 'success',
        message: 'Link de recuperação enviado para sua caixa de entrada!',
        durationMs: 3000,
      });
    }
  }

  return (
    <main className="relative min-h-dvh w-full max-w-full overflow-x-hidden bg-[#F8FAFC] text-[#09090B] dark:bg-[#141417] dark:text-white md:grid md:grid-cols-2 md:items-stretch">
      {/* Botão flutuante de troca de tema */}
      <div className="fixed top-4 right-4 z-30">
        <button
          type="button"
          data-testid="auth-theme-toggle-btn"
          onClick={() => toggleDocumentTheme()}
          aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
          title={isDark ? 'Tema Claro' : 'Tema Escuro'}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white/95 px-3 text-xs font-medium text-zinc-700 shadow-2xs backdrop-blur transition hover:bg-zinc-50 hover:text-[#09090B] dark:border-white/15 dark:bg-[#1F1F23]/95 dark:text-zinc-200 dark:hover:bg-[#27272C] dark:hover:text-white"
        >
          {isDark ? (
            <Sun className="size-3.5 text-zinc-300" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Moon className="size-3.5 text-zinc-600" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isDark ? 'Claro' : 'Escuro'}</span>
        </button>
      </div>

      {/* Left Promise Panel (Desktop esquerda: mensagem centralizada + download universal Windows e CMD) */}
      <section
        aria-label="Apresentação CompanyGen"
        className="order-2 flex min-w-0 flex-col items-center justify-center border-t border-zinc-200/80 bg-[#FAFAFA] p-8 text-center text-[#09090B] dark:border-white/10 dark:bg-[#111114] dark:text-white md:order-1 md:border-t-0 md:border-r md:p-12"
      >
        <div className="mx-auto flex w-full max-w-md flex-col items-center gap-6">
          <h1 className="font-serif text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] text-[#09090B] dark:text-white sm:text-[42px]">
            Sua loja online e seu WhatsApp trabalhando juntos
          </h1>

          {/* Download Universal para Todos os Windows + CMD */}
          <div
            data-testid="landing-windows-download-box"
            className="w-full rounded-2xl border border-zinc-200/90 bg-white p-4 text-left shadow-xs dark:border-white/10 dark:bg-[#18181B]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Monitor className="size-4 text-[#2563EB] dark:text-blue-400" strokeWidth={1.8} aria-hidden="true" />
                <span className="text-xs font-bold tracking-tight text-[#09090B] dark:text-white">
                  App Desktop · Todos os Windows
                </span>
              </div>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300">
                v1.1.0 · Win 11 / 10 / 8 / 7
              </span>
            </div>

            <a
              href="/api/desktop/download?os=win"
              download="CompanyGen-Setup-1.1.0-Windows-Universal.exe"
              data-testid="landing-download-windows-universal"
              className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#09090B] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-zinc-800 dark:bg-white dark:text-[#09090B] dark:hover:bg-zinc-200"
            >
              <Download className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span>Baixar Instalador Universal (.exe)</span>
            </a>

            <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
              <a
                href="/api/desktop/download?os=win64"
                download="CompanyGen-Windows-64bit-x64-1.1.0.exe"
                data-testid="landing-download-win64"
                className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-[#2563EB] dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
              >
                Windows 64-bit
              </a>
              <a
                href="/api/desktop/download?os=win32"
                download="CompanyGen-Windows-32bit-x86-1.1.0.exe"
                data-testid="landing-download-win32"
                className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-[#2563EB] dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
              >
                Windows 32-bit
              </a>
              <a
                href="/api/desktop/download?os=win-arm64"
                download="CompanyGen-Windows-ARM64-1.1.0.exe"
                data-testid="landing-download-win-arm64"
                className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold text-zinc-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-[#2563EB] dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
              >
                Windows ARM64
              </a>
            </div>

            <div className="mt-3 rounded-xl border border-zinc-200/80 bg-[#F8FAFC] p-2.5 dark:border-white/10 dark:bg-[#111114]">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  <Terminal className="size-3.5 text-zinc-500" strokeWidth={1.8} aria-hidden="true" />
                  Instalar direto pelo CMD
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href="/api/desktop/install.cmd"
                    download="instalar-companygen.cmd"
                    data-testid="landing-download-cmd-script"
                    className="text-[10px] font-semibold text-zinc-500 underline underline-offset-2 hover:text-[#09090B] dark:text-zinc-400 dark:hover:text-white"
                  >
                    Baixar .cmd
                  </a>
                  <button
                    type="button"
                    data-testid="landing-copy-cmd-btn"
                    onClick={() => void handleCopyCmdInstall()}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-0.5 text-[10px] font-bold text-[#09090B] transition hover:bg-zinc-100 dark:border-white/15 dark:bg-[#27272C] dark:text-white dark:hover:bg-white/10"
                  >
                    {cmdCopied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                    <span>{cmdCopied ? 'Copiado!' : 'Copiar CMD'}</span>
                  </button>
                </div>
              </div>
              <code
                data-testid="landing-cmd-command"
                className="block overflow-x-auto whitespace-nowrap rounded-lg bg-[#09090B] px-2.5 py-1.5 font-mono text-[10px] text-zinc-100 dark:bg-black/60"
              >
                {windowsCmdInstallCommand}
              </code>
            </div>
          </div>
        </div>
      </section>

      {/* Right Auth Column (Desktop direita: login limpo sem borda externa arredondada) */}
      <section
        aria-labelledby="auth-heading"
        className="order-1 flex min-w-0 items-center justify-center bg-white px-6 py-10 text-[#09090B] dark:bg-[#18181B] dark:text-white sm:p-8 md:order-2 md:p-12"
      >
        <div className="w-full max-w-[400px]">
          {validatedInvite ? (
            <div
              data-testid="auth-invite-banner"
              className="mb-5 flex flex-col gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-xs text-zinc-800 dark:border-white/15 dark:bg-white/[0.04] dark:text-zinc-200"
            >
              <div className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-zinc-700 dark:text-zinc-200" strokeWidth={1.75} />
                <div>
                  <p className="font-semibold text-[#09090B] dark:text-white">
                    Convite {validatedInvite.code} validado (+{validatedInvite.credits} créditos de IA)
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                    Entre ou crie sua conta abaixo para resgatar seus créditos imediatamente.
                  </p>
                </div>
              </div>
              {validatedInvite.code.toUpperCase() === 'AI10-FARM-LUME' ? (
                <button
                  type="button"
                  data-testid="auth-open-showcase-lume-btn"
                  onClick={async () => {
                    try {
                      const r = await fetch('/api/access/local-showcase-login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ code: 'AI10-FARM-LUME' }),
                      });
                      const j = await r.json().catch(() => null);
                      if (r.ok && j?.ok && j.token) {
                        saveLocalShowcaseSession({
                          token: j.token,
                          user: j.user,
                          code: 'AI10-FARM-LUME',
                          credits: Number(j.credits) || 65,
                          balance: Number(j.balance ?? 65),
                          savedAt: new Date().toISOString(),
                        });
                      } else {
                        setFeedback({
                          error: true,
                          message: j?.error || 'Não foi possível carregar o perfil de teste.',
                        });
                      }
                    } catch (err) {
                      console.warn('[AuthFlowView] Falha ao entrar no perfil showcase:', err);
                      setFeedback({
                        error: true,
                        message: 'Erro de conexão ao carregar o perfil de teste.',
                      });
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-center text-xs font-semibold text-[#09090B] transition hover:bg-zinc-100 dark:border-white/15 dark:bg-[#27272C] dark:text-white dark:hover:bg-white/10"
                >
                  Carregar Perfil de Teste (AI10-FARM-LUME)
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Cabeçalho do Login centralizado */}
          <div className="flex flex-col items-center text-center">
            <img
              src={getBrandHorizontalLogo(isDark)}
              alt="CompanyGen"
              data-testid="auth-brand-logo"
              className="mb-4 h-7 w-auto object-contain bg-transparent"
            />
            <h2
              id="auth-heading"
              className="text-2xl font-semibold tracking-tight text-[#09090B] dark:text-white"
            >
              {mode === 'signup'
                ? 'Criar conta da sua loja'
                : 'Acessar painel da loja'}
            </h2>
            <p className="mt-1.5 max-w-xs text-sm text-zinc-600 dark:text-zinc-400">
              {mode === 'signup'
                ? 'Configure sua vitrine com IA e conecte seu atendimento em poucos minutos.'
                : 'Informe suas credenciais para gerenciar catálogo, vitrine e atendimento.'}
            </p>
          </div>

          {/* Seletor segmentado profissional de modo (Entrar vs Criar Loja) */}
          <div
            role="tablist"
            aria-label="Modo de acesso"
            className="mt-6 grid grid-cols-2 rounded-xl border border-zinc-200/80 bg-zinc-100/90 p-1 dark:border-white/10 dark:bg-white/[0.04]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setFeedback(null);
              }}
              className={
                mode === 'login'
                  ? 'rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#09090B] shadow-2xs transition dark:bg-[#27272C] dark:text-white'
                  : 'rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 transition hover:text-[#09090B] dark:text-zinc-400 dark:hover:text-white'
              }
            >
              Entrar na conta
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup');
                setFeedback(null);
              }}
              className={
                mode === 'signup'
                  ? 'rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#09090B] shadow-2xs transition dark:bg-[#27272C] dark:text-white'
                  : 'rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 transition hover:text-[#09090B] dark:text-zinc-400 dark:hover:text-white'
              }
            >
              Criar conta da loja
            </button>
          </div>

          <form
            role="form"
            aria-label={
              mode === 'signup'
                ? 'Cadastro de Nova Loja'
                : 'Acesso ao Painel da Loja'
            }
            onSubmit={handleSubmit}
            className="mt-5 space-y-4"
          >
            {mode === 'signup' ? (
              <div>
                <label
                  htmlFor="auth-company-name"
                  className="mb-1.5 block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  Nome da loja
                </label>
                <div className="relative">
                  <Building2
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                    strokeWidth={1.65}
                    aria-hidden="true"
                  />
                  <input
                    id="auth-company-name"
                    type="text"
                    required
                    aria-required="true"
                    minLength={2}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Ex: Atelier Bella Vista"
                    className="h-11 w-full rounded-xl border border-zinc-300 bg-white pl-10 pr-3.5 text-sm text-[#09090B] placeholder:text-zinc-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 dark:border-white/15 dark:bg-[#141417] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-[#3B82F6] dark:focus:ring-[#3B82F6]/20"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                {mode === 'signup' ? 'E-mail corporativo' : 'E-mail de acesso'}
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  aria-required="true"
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="lojista@empresa.com.br"
                  className="h-11 w-full rounded-xl border border-zinc-300 bg-white pl-10 pr-3.5 text-sm text-[#09090B] placeholder:text-zinc-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 dark:border-white/15 dark:bg-[#141417] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-[#3B82F6] dark:focus:ring-[#3B82F6]/20"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  {mode === 'signup' ? 'Senha (mín. 6 caracteres)' : 'Senha'}
                </label>
                {mode === 'login' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(email);
                      setResetMessage('');
                      setResetModalOpen(true);
                    }}
                    className="text-xs font-medium text-zinc-500 transition hover:text-[#2563EB] dark:text-zinc-400 dark:hover:text-white"
                  >
                    Esqueci minha senha
                  </button>
                ) : null}
              </div>

              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  aria-required="true"
                  minLength={mode === 'signup' ? 6 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-xl border border-zinc-300 bg-white pl-10 pr-11 text-sm text-[#09090B] placeholder:text-zinc-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 dark:border-white/15 dark:bg-[#141417] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-[#3B82F6] dark:focus:ring-[#3B82F6]/20"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar Senha' : 'Mostrar Senha'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="bg-transparent absolute inset-y-0 right-1 flex w-10 items-center justify-center rounded-lg border-0 text-zinc-500 shadow-none transition hover:text-[#09090B] dark:text-zinc-400 dark:hover:text-white"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" strokeWidth={1.65} aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" strokeWidth={1.65} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {feedback ? (
              <div
                role={feedback.error ? 'alert' : 'status'}
                className={
                  feedback.duplicate
                    ? 'rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200'
                    : feedback.error
                      ? 'rounded-xl border border-red-300/70 bg-red-50/80 p-3 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/30 dark:text-red-300'
                      : 'rounded-xl border border-emerald-300/70 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-200'
                }
              >
                <span>{feedback.message}</span>
                {feedback.duplicate ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setFeedback(null);
                    }}
                    className="ml-2 font-semibold underline underline-offset-4"
                  >
                    Fazer Login
                  </button>
                ) : null}
              </div>
            ) : null}

            {mode === 'signup' ? (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs text-zinc-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400">
                <input
                  type="checkbox"
                  data-testid="auth-terms-checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 rounded border-zinc-300 text-[#2563EB] focus:ring-[#2563EB] dark:border-white/20"
                />
                <span>
                  Li e aceito os{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setLegalTab('terms');
                      setLegalOpen(true);
                    }}
                    className="font-semibold text-[#2563EB] underline underline-offset-2 dark:text-blue-400"
                  >
                    Termos de Uso
                  </button>{' '}
                  e a{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setLegalTab('privacy');
                      setLegalOpen(true);
                    }}
                    className="font-semibold text-[#2563EB] underline underline-offset-2 dark:text-blue-400"
                  >
                    Política de Privacidade (LGPD)
                  </button>
                  .
                </span>
              </label>
            ) : null}

            <ActionButton
              type="submit"
              variant="primary"
              size={46}
              fullWidth
              disabled={mode === 'login' ? isLoginBlocked : isSignupBlocked}
              isLoading={busy}
              loadingText={mode === 'signup' ? 'Criando loja...' : 'Entrando...'}
              className="cg-brand-blue bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-60"
              rightIcon={
                mode === 'signup' ? (
                  <Check className="size-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden="true" />
                )
              }
            >
              {mode === 'signup'
                ? 'Criar Conta e Iniciar'
                : 'Entrar no Painel'}
            </ActionButton>
          </form>

          {/* Divisor discreto + Bloco organizado de Código de Ativação */}
          <div className="relative my-6 flex items-center">
            <div className="flex-grow border-t border-zinc-200 dark:border-white/10" />
            <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              ou código de acesso
            </span>
            <div className="flex-grow border-t border-zinc-200 dark:border-white/10" />
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label
                htmlFor="auth-activation-code"
                className="text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                Código de ativação
              </label>
              <button
                type="button"
                data-testid="auth-open-access-btn"
                onClick={() => {
                  try {
                    const url = new URL(window.location.href);
                    url.pathname = '/access';
                    url.searchParams.delete('route');
                    window.history.pushState({}, '', url.toString());
                  } catch (err) {
                    console.warn('[AuthFlowView] Falha ao atualizar histórico de navegação:', err);
                  }
                  window.dispatchEvent(new CustomEvent('companygen:open-access'));
                }}
                className="text-[11px] font-medium text-zinc-500 transition hover:text-[#09090B] dark:text-zinc-400 dark:hover:text-white"
              >
                Tela de convite completa
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <KeyRound
                  className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <input
                  id="auth-activation-code"
                  data-testid="auth-activation-code-input"
                  type="text"
                  autoComplete="off"
                  spellCheck="false"
                  maxLength={16}
                  value={activationCode}
                  onChange={(e) => setActivationCode(normalizeInviteCodeInput(e.target.value))}
                  placeholder="AI10-XXXX-XXXX"
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 font-mono text-xs font-semibold tracking-wider text-[#09090B] placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-zinc-400 focus:border-[#2563EB] focus:outline-none dark:border-white/15 dark:bg-[#141417] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-[#3B82F6]"
                />
              </div>
              <button
                type="button"
                data-testid="auth-enter-with-code-btn"
                disabled={busy || codeBusy}
                onClick={() => void handleEnterWithActivationCode()}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-[#09090B] transition hover:bg-zinc-100 disabled:opacity-60 dark:border-white/15 dark:bg-[#27272C] dark:text-white dark:hover:bg-white/10"
              >
                <span>{codeBusy ? 'Validando...' : 'Entrar com código'}</span>
              </button>
            </div>
          </div>

          {/* Rodapé legal discreto centralizado */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3 border-t border-zinc-100 pt-4 text-[11px] text-zinc-500 dark:border-white/10 dark:text-zinc-400">
            <button
              type="button"
              data-testid="auth-open-privacy-link"
              onClick={() => {
                setLegalTab('privacy');
                setLegalOpen(true);
              }}
              className="transition hover:text-[#09090B] dark:hover:text-white"
            >
              Privacidade
            </button>
            <span className="text-zinc-300 dark:text-zinc-700">·</span>
            <button
              type="button"
              data-testid="auth-open-terms-link"
              onClick={() => {
                setLegalTab('terms');
                setLegalOpen(true);
              }}
              className="transition hover:text-[#09090B] dark:hover:text-white"
            >
              Termos de Uso
            </button>
            <span className="text-zinc-300 dark:text-zinc-700">·</span>
            <a
              href="mailto:privacidade@companygen.store"
              className="transition hover:text-[#09090B] dark:hover:text-white"
            >
              Contato DPO
            </a>
          </div>
        </div>
      </section>

      {/* TELA 03: Modal Recuperar Senha */}
      <ModalContainer
        open={resetModalOpen}
        onOpenChange={setResetModalOpen}
        role="dialog"
        maxWidth="sm"
        mobileHeight="auto"
        preventCloseWhileSubmitting={resetBusy}
        title="Recuperar Acesso à Conta"
        description="Digite o e-mail cadastrado na sua loja para enviarmos o link de recuperação."
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <ActionButton
              variant="secondary"
              size={44}
              disabled={resetBusy}
              onClick={() => setResetModalOpen(false)}
            >
              Cancelar
            </ActionButton>
            <ActionButton
              type="submit"
              form="reset-password-form"
              variant="primaryGradient"
              size={46}
              disabled={!resetEmail.includes('@')}
              isLoading={resetBusy}
              loadingText="Enviando..."
              className="dark:bg-white dark:text-[#09090B] dark:hover:bg-zinc-200"
              leftIcon={<Mail className="size-4 bg-transparent" strokeWidth={1.75} aria-hidden="true" />}
            >
              Enviar Link de Recuperação
            </ActionButton>
          </div>
        }
      >
        <form
          id="reset-password-form"
          onSubmit={handleResetPassword}
          className="space-y-4"
        >
          <div>
            <label
              htmlFor="reset-password-email"
              className="mb-1.5 block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
            >
              E-mail cadastrado
            </label>
            <input
              id="reset-password-email"
              type="email"
              required
              autoFocus
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="lojista@empresa.com.br"
              className="h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-sm text-[#09090B] placeholder:text-zinc-400 focus:border-[#09090B] focus:outline-none focus:ring-2 focus:ring-zinc-900/10 dark:border-white/15 dark:bg-[#141417] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-white"
            />
          </div>

          {resetMessage ? (
            <p
              role="status"
              className="rounded-xl border border-emerald-300/70 bg-emerald-50/70 p-3 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-200"
            >
              {resetMessage}
            </p>
          ) : null}
        </form>
      </ModalContainer>
      <LegalDocumentsModal open={legalOpen} initialTab={legalTab} onOpenChange={setLegalOpen} />
    </main>
  );
}
