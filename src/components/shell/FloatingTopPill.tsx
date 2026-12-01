import * as React from 'react';
import { m } from 'motion/react';
import {
  Coins,
  Download,
  FileSpreadsheet,
  FolderClosed,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SidebarTab } from './Sidebar';
import { cn } from '@/lib/utils';
import { toggleDocumentTheme, useDocumentDarkMode } from '@/utils/themeLogos';

export interface FloatingTopPillProps {
  activeTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
  onPrefetchTab?: (tab: SidebarTab) => void;
  onOpenVitrine: () => void;
  onPrefetchVitrine?: () => void;
  isOnline?: boolean;
  whatsappConnected?: boolean;
  isAdmin?: boolean;
  waitingHumanCount?: number;
  creditBalance?: number;
  onOpenCheckout?: () => void;
  onLogout?: () => void;
}

export function FloatingTopPill({
  activeTab,
  onSelectTab,
  onPrefetchTab,
  onOpenVitrine,
  onPrefetchVitrine,
  isOnline = true,
  whatsappConnected = false,
  isAdmin = false,
  waitingHumanCount = 0,
  creditBalance,
  onOpenCheckout,
  onLogout,
}: FloatingTopPillProps) {
  const tabs: Array<{
    id: SidebarTab;
    testId: string;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    badge?: number;
    urgentBadge?: number;
  }> = [
    {
      id: 'store',
      testId: 'top-pill-tab-store',
      label: 'Minha Loja',
    },
    {
      id: 'whatsapp',
      testId: 'top-pill-tab-whatsapp',
      label: 'WhatsApp',
      icon: MessageCircle,
      urgentBadge: waitingHumanCount > 0 ? waitingHumanCount : undefined,
    },
    {
      id: 'settings',
      testId: 'top-pill-tab-settings',
      label: 'Ajustes',
      icon: Settings,
    },
  ];

  const isDark = useDocumentDarkMode();
  const [activeWppPanel, setActiveWppPanel] = React.useState<string>('none');
  React.useEffect(() => {
    const onState = (ev: Event) => {
      const detail = (ev as CustomEvent<{ panelId?: string }>)?.detail;
      if (detail && typeof detail.panelId === 'string') {
        setActiveWppPanel(detail.panelId);
      }
    };
    window.addEventListener('companygen:wpp-panel-state', onState);
    return () => window.removeEventListener('companygen:wpp-panel-state', onState);
  }, []);

  const showRightUtilities = Boolean(onLogout);
  const formattedCredits =
    typeof creditBalance === 'number'
      ? Number.isInteger(creditBalance)
        ? String(creditBalance)
        : creditBalance.toFixed(1).replace('.', ',')
      : '0';

  const dispatchStoreAction = (action: string) => {
    window.dispatchEvent(new CustomEvent('companygen:store-action', { detail: { action } }));
  };

  const dispatchWppPanel = (panelId: string) => {
    window.dispatchEvent(new CustomEvent('companygen:wpp-open-panel', { detail: { panelId } }));
  };

  const wppSubTools: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    dot?: boolean;
  }> = [
    { id: 'connection', label: whatsappConnected ? 'Online' : 'Conectar', icon: whatsappConnected ? Wifi : WifiOff },
    { id: 'human_queue', label: 'Fila Humana', icon: Users, dot: waitingHumanCount > 0 },
    { id: 'docs', label: 'Biblioteca', icon: FolderClosed },
    { id: 'simulator', label: 'Simulador', icon: Smartphone },
  ];

  return (
    <div className="sticky top-0 z-40 mx-auto w-full max-w-[1360px] px-2 pt-3 pb-1 sm:px-6 sm:pt-4">
      <div className="flex flex-wrap items-center justify-center gap-2 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center">
        <div className="hidden lg:block" aria-hidden="true" />

        <nav
          aria-label="Navegação principal"
          data-testid="editorial-top-pill"
          className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-[#CBD5E1] bg-white p-1 shadow-[0_8px_24px_rgba(15,23,42,0.08)] dark:border-white/15 dark:bg-[#18181B]"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={tab.testId}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(tab.id)}
                onMouseEnter={() => onPrefetchTab?.(tab.id)}
                onFocus={() => onPrefetchTab?.(tab.id)}
                className={cn(
                  'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11.5px] transition-colors sm:px-3.5 sm:text-[13px]',
                  isActive
                    ? 'font-semibold text-white'
                    : 'font-medium text-[#09090B] hover:bg-[#F1F5F9] dark:text-slate-200 dark:hover:bg-white/10',
                )}
              >
                {isActive ? (
                  <m.span
                    layoutId="editorial-top-pill-active"
                    className="absolute inset-0 rounded-full bg-[#09090B] dark:bg-white/15"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  />
                ) : null}
                {Icon ? (
                  <Icon
                    className={cn(
                      'relative z-10 hidden size-3.5 sm:inline-block',
                      isActive ? 'text-white' : 'text-current',
                    )}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative z-10">{tab.label}</span>
                {tab.id === 'whatsapp' ? (
                  <span
                    data-testid="top-pill-wpp-live-dot"
                    title={whatsappConnected ? 'WhatsApp Conectado' : 'WhatsApp desconectado'}
                    className={cn(
                      'relative z-10 size-2 rounded-full',
                      whatsappConnected ? 'bg-[#10B981]' : 'bg-amber-400',
                    )}
                  />
                ) : null}
                {typeof tab.urgentBadge === 'number' && tab.urgentBadge > 0 ? (
                  <span
                    data-testid="top-pill-whatsapp-human-badge"
                    className="relative z-10 inline-flex items-center gap-1 rounded-full bg-[#FF2E54] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white animate-pulse"
                  >
                    {tab.urgentBadge}
                  </span>
                ) : typeof tab.badge === 'number' && tab.badge > 0 ? (
                  <span
                    className={cn(
                      'relative z-10 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[#2563EB]/10 text-[#2563EB]',
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}

          <span className="mx-0.5 h-4 w-px shrink-0 bg-[#E2E8F0] sm:mx-1" aria-hidden="true" />

          <button
            type="button"
            data-testid="top-pill-open-vitrine"
            onClick={onOpenVitrine}
            onMouseEnter={() => onPrefetchVitrine?.()}
            onFocus={() => onPrefetchVitrine?.()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-[11.5px] font-semibold text-[#09090B] transition-colors hover:bg-[#EFF6FF] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10 sm:gap-2 sm:px-3.5 sm:text-[13px]"
          >
            <span
              data-testid="top-pill-vitrine-status-dot"
              className={cn(
                'size-2 rounded-full sm:size-2.5',
                isOnline ? 'bg-[#10B981]' : 'bg-amber-500',
              )}
              style={{
                boxShadow: isOnline
                  ? '0 0 0 3px rgba(16, 185, 129, 0.22)'
                  : '0 0 0 3px rgba(245, 158, 11, 0.20)',
              }}
            />
            <span className="sm:hidden">Vitrine</span>
            <span className="hidden sm:inline">Prévia da Vitrine</span>
          </button>

          {isAdmin ? (
            <>
              <span className="mx-0.5 h-4 w-px shrink-0 bg-[#E2E8F0] sm:mx-1" aria-hidden="true" />

              <button
                type="button"
                data-testid="top-pill-tab-admin"
                aria-current={activeTab === 'admin' ? 'page' : undefined}
                onClick={() => onSelectTab('admin')}
                className={cn(
                  'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11.5px] transition-colors sm:px-3.5 sm:text-[13px]',
                  activeTab === 'admin'
                    ? 'font-semibold text-white'
                    : 'font-semibold text-[#334155] hover:bg-[#EFF6FF] hover:text-[#2563EB]',
                )}
                title="Acessar Painel Admin"
              >
                {activeTab === 'admin' ? (
                  <m.span
                    layoutId="editorial-top-pill-active"
                    className="absolute inset-0 rounded-full bg-[#09090B]"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  />
                ) : null}
                <ShieldCheck
                  className={cn(
                    'relative z-10 size-3.5',
                    activeTab === 'admin' ? 'text-white' : 'text-[#2563EB]',
                  )}
                  aria-hidden="true"
                />
                <span className="relative z-10">Admin</span>
              </button>
            </>
          ) : null}

          {typeof creditBalance === 'number' ? (
            <>
              <span className="mx-0.5 h-4 w-px shrink-0 bg-[#E2E8F0] dark:bg-white/15 sm:mx-1" aria-hidden="true" />
              <button
                type="button"
                data-testid="top-pill-credits-btn"
                onClick={onOpenCheckout}
                title="Saldo de créditos IA · Clique para recarregar"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11.5px] font-semibold tabular-nums text-[#09090B] transition-colors hover:bg-[#EFF6FF] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10 sm:px-3 sm:text-[12.5px]"
              >
                <Coins className="size-3.5 text-[#2563EB] dark:text-emerald-400" aria-hidden="true" />
                <span>{formattedCredits} cr</span>
              </button>
            </>
          ) : null}

          <span className="mx-0.5 h-4 w-px shrink-0 bg-[#E2E8F0] dark:bg-white/15 sm:mx-1" aria-hidden="true" />
          <button
            type="button"
            data-testid="top-pill-theme-toggle-btn"
            onClick={() => toggleDocumentTheme()}
            aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            title={isDark ? 'Tema Claro' : 'Tema Escuro'}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[#334155] transition-colors hover:bg-[#F1F5F9] hover:text-[#09090B] dark:text-white dark:hover:bg-white/10"
          >
            {isDark ? <Sun className="size-3.5" aria-hidden="true" /> : <Moon className="size-3.5" aria-hidden="true" />}
          </button>
        </nav>

        {showRightUtilities ? (
          <div className="flex items-center justify-end gap-1.5">
            {onLogout ? (
              <button
                type="button"
                data-testid="top-pill-logout-btn"
                onClick={onLogout}
                title="Sair da conta"
                aria-label="Sair da conta"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-medium text-[#475569] shadow-[0_4px_14px_rgba(15,23,42,0.05)] transition-colors hover:border-[#CBD5E1] hover:bg-[#F8FAFC] hover:text-[#09090B] dark:border-white/15 dark:bg-[#222226] dark:text-slate-200"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sair</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="hidden lg:block" aria-hidden="true" />
        )}
      </div>

      {/* Sub-barra contextual conectada diretamente à navbar central para Minha Loja e WhatsApp */}
      {(activeTab === 'store' || activeTab === 'whatsapp') && (
        <div
          data-testid="central-connected-subnav"
          className="mt-2 flex justify-center"
        >
          <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[#CBD5E1] bg-white px-2 py-1 shadow-[0_6px_20px_rgba(15,23,42,0.07)] dark:border-white/15 dark:bg-[#18181B]">
            {activeTab === 'store' ? (
              <>
                <button
                  type="button"
                  data-testid="central-store-new-product-btn"
                  onClick={() => dispatchStoreAction('new_product')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10"
                >
                  <Plus className="size-3.5 text-[#2563EB] dark:text-blue-400" aria-hidden="true" />
                  <span>Novo Produto</span>
                </button>
                <button
                  type="button"
                  data-testid="central-store-import-btn"
                  onClick={() => dispatchStoreAction('import_xlsx')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-white/10"
                >
                  <FileSpreadsheet className="size-3.5 text-[#059669] dark:text-emerald-400" aria-hidden="true" />
                  <span>Importar Planilha</span>
                </button>
                <button
                  type="button"
                  data-testid="central-store-composer-btn"
                  onClick={() => dispatchStoreAction('open_composer')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-white/10"
                >
                  <Sparkles className="size-3.5 text-[#2563EB] dark:text-blue-400" aria-hidden="true" />
                  <span>Personalizar Vitrine</span>
                </button>
                <button
                  type="button"
                  data-testid="central-store-zip-btn"
                  onClick={() => dispatchStoreAction('download_zip')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-white/10"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>Baixar .ZIP</span>
                </button>
              </>
            ) : (
              wppSubTools.map((tool) => {
                const ToolIcon = tool.icon;
                const isOpen = activeWppPanel === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-testid={`wpp-nav-btn-${tool.id}`}
                    aria-expanded={isOpen}
                    onClick={() => dispatchWppPanel(tool.id)}
                    className={cn(
                      'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] font-bold transition-colors',
                      isOpen
                        ? 'bg-[#09090B] text-white dark:bg-white dark:text-[#09090B]'
                        : 'text-[#09090B] hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10',
                    )}
                  >
                    <ToolIcon
                      className={cn(
                        'size-3.5 shrink-0',
                        !isOpen && tool.id === 'connection' && whatsappConnected ? 'text-[#059669] dark:text-emerald-400' : '',
                      )}
                      aria-hidden="true"
                    />
                    <span>{tool.label}</span>
                    {tool.dot ? (
                      <span className="size-2 rounded-full bg-[#FF2E54]" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
