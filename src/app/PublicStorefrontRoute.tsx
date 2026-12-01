import { useEffect, useRef, useState } from 'react';
import { LazyMotion, domAnimation } from 'motion/react';
import { ShoppingBag } from 'lucide-react';
import {
  BusinessProfileSchema,
  createEmptyProfile,
  type BusinessProfile,
} from '@/schemas/profile.schema';
import { sanitizeFormulaV9Document } from '@/schemas/formula-v9.schema';
import { rewritePublicPageLinks, sanitizePublicStorefrontHtml } from '../../shared/storefront-public-export.mjs';
import { authenticatedFetch } from '@/services/supabase-client';
import { SkeletonBlock } from '@/components/ui';
import { RouteErrorBoundary } from '@/components/ui/ErrorBoundary';
import { lazyNamed } from '@/utils/chunk-recovery';

const CustomerStorefrontView = lazyNamed(
  () => import('@/components/views/storefront/CustomerStorefrontView'),
  'CustomerStorefrontView',
);

export interface PublicStoreRouteTarget {
  isPublicStore: boolean;
  targetOwnerId: string;
  targetSlug: string;
}

export function readPublicStoreRouteTarget(): PublicStoreRouteTarget {
  if (typeof window === 'undefined') {
    return { isPublicStore: false, targetOwnerId: '', targetSlug: '' };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view')?.trim().toLowerCase();
    const targetOwnerId = params.get('u')?.trim() || '';
    let targetSlug = params.get('loja')?.trim() || '';
    const pathMatch = window.location.pathname.match(/^\/(?:l|loja)\/([^/?#]+)/i);
    if (!targetSlug && pathMatch?.[1]) {
      targetSlug = decodeURIComponent(pathMatch[1]).trim();
    }
    const isPublicStore = view === 'store' || Boolean(targetSlug);
    return { isPublicStore, targetOwnerId, targetSlug };
  } catch {
    return { isPublicStore: false, targetOwnerId: '', targetSlug: '' };
  }
}

export function PublicStorefrontRoute({
  targetOwnerId,
  targetSlug,
}: {
  targetOwnerId: string;
  targetSlug: string;
}) {
  const lookupKey = targetOwnerId || targetSlug;
  const isAdminPreview =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('adminPreview') === '1';
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [publicProfile, setPublicProfile] = useState<BusinessProfile | null>(null);
  const [cg1PublicHtml, setCg1PublicHtml] = useState<string>('');
  const [isDraftStore, setIsDraftStore] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const publicationRevisionRef = useRef(0);
  const firstLoadRef = useRef(true);

  useEffect(() => {
    let active = true;
    async function loadPublicStore() {
      if (!lookupKey) {
        if (active) {
          setErrorMessage('Vitrine pública não especificada.');
          setLoading(false);
        }
        return;
      }
      if (firstLoadRef.current) setLoading(true);
      setErrorMessage('');
      try {
        const endpoint = isAdminPreview
          ? `/api/admin/users/${encodeURIComponent(lookupKey)}/storefront`
          : `/api/public/store/${encodeURIComponent(lookupKey)}`;
        const res = isAdminPreview
          ? await authenticatedFetch(endpoint, { cache: 'no-store' })
          : await fetch(endpoint, { cache: 'no-store' });
        const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (!res.ok || !payload?.ok) {
          throw new Error(String(payload?.error || 'Vitrine não encontrada ou ainda não publicada.'));
        }
        if (!active) return;

        setIsDraftStore(Boolean(payload.draft));
        publicationRevisionRef.current = Math.max(0, Number(payload.publicationRevision) || 0);
        const requestedPage = typeof window !== 'undefined'
          ? String(new URLSearchParams(window.location.search).get('page') || '').trim().toLowerCase()
          : '';
        const extraPages = payload.extraPages && typeof payload.extraPages === 'object'
          ? payload.extraPages as Record<string, unknown>
          : {};
        const pageHtml = requestedPage && /^[a-z0-9-]+$/.test(requestedPage)
          ? extraPages[`${requestedPage}.html`]
          : null;
        const sanitizedPublicHtml =
          typeof (pageHtml || payload.cg1PublicHtml) === 'string' ? sanitizePublicStorefrontHtml(String(pageHtml || payload.cg1PublicHtml)) : '';
        const rawPublicHtml =
          sanitizedPublicHtml && typeof window !== 'undefined'
            ? sanitizedPublicHtml.replace(/(src=["'])(\/api\/store-molde\/)/gi, `$1${window.location.origin}$2`)
            : sanitizedPublicHtml;
        setCg1PublicHtml(rewritePublicPageLinks(rawPublicHtml, lookupKey, extraPages));
        const irData = (payload.formulasIr && typeof payload.formulasIr === 'object'
          ? payload.formulasIr
          : null) as Record<string, unknown> | null;
        const prof = (payload.profile && typeof payload.profile === 'object'
          ? payload.profile
          : {}) as Record<string, unknown>;
        const profBiz = (prof.business || {}) as Record<string, unknown>;
        const profBrand = (prof.brand || {}) as Record<string, unknown>;
        const profWa = (prof.whatsapp || {}) as Record<string, unknown>;
        const profPay = (prof.payment || {}) as Record<string, unknown>;
        const profDel = (prof.delivery || {}) as Record<string, unknown>;
        const profCat = (prof.catalog || {}) as Record<string, unknown>;
        const profPub = (prof.publishedStore || {}) as Record<string, unknown>;

        const storeInfo = (irData?.storeInfo || {}) as Record<string, unknown>;
        const designTokens = (irData?.designTokens || irData?.themeTokens || {}) as Record<string, unknown>;
        const catalogList =
          Array.isArray(profCat.products) && profCat.products.length > 0
            ? profCat.products
            : Array.isArray(irData?.catalog)
              ? irData.catalog
              : [];

        const base = createEmptyProfile();
        const rawModel = String(profBiz.businessModel || storeInfo.businessModel || '');
        const businessModel =
          rawModel === 'produtos' || rawModel === 'servicos' || rawModel === 'hibrido' || rawModel === 'sob_medida'
            ? rawModel
            : 'hibrido';

        const hydratedBase = BusinessProfileSchema.parse({
          ...base,
          business: {
            ...base.business,
            name: String(profBiz.name || storeInfo.name || 'Vitrine Online'),
            segment: String(profBiz.segment || storeInfo.segment || 'Geral'),
            businessModel,
            description: String(profBiz.description || storeInfo.description || ''),
            address: String(profBiz.address || storeInfo.address || ''),
            hours: String(profBiz.hours || storeInfo.hours || ''),
          },
          brand: {
            ...base.brand,
            logoUrl: String(profBrand.logoUrl || storeInfo.logoUrl || ''),
            storefrontPhotoUrl: String(profBrand.storefrontPhotoUrl || storeInfo.storefrontPhotoUrl || ''),
            primaryColor:
              typeof profBrand.primaryColor === 'string' && profBrand.primaryColor
                ? profBrand.primaryColor
                : typeof designTokens.accent === 'string' && designTokens.accent
                  ? designTokens.accent
                  : base.brand.primaryColor,
            accentColor:
              typeof profBrand.accentColor === 'string' && profBrand.accentColor
                ? profBrand.accentColor
                : typeof designTokens.accent === 'string' && designTokens.accent
                  ? designTokens.accent
                  : base.brand.accentColor,
          },
          whatsapp: {
            ...base.whatsapp,
            connected: Boolean(profWa.phoneE164 || storeInfo.whatsappE164),
            phoneE164: String(profWa.phoneE164 || storeInfo.whatsappE164 || ''),
            displayPhone: String(profWa.displayPhone || profWa.phoneE164 || storeInfo.whatsappE164 || ''),
          },
          payment: {
            ...base.payment,
            pixDiscountPercent: Number(profPay.pixDiscountPercent ?? storeInfo.pixDiscountPercent ?? 0) || 0,
          },
          delivery: {
            ...base.delivery,
            defaultFeeCents: Number(profDel.defaultFeeCents || 0) || 0,
          },
          catalog: {
            products: catalogList,
          },
          publishedStore: {
            ...base.publishedStore,
            published: !payload.draft,
            publicSlug: String(profPub.publicSlug || targetSlug || lookupKey),
          },
          storeLayout: {
            ...base.storeLayout,
            ...(irData ? { formulasIr: irData } : {}),
          },
        });

        const hydrated: BusinessProfile = irData
          ? {
              ...hydratedBase,
              storeLayout: {
                ...hydratedBase.storeLayout,
                formulasIr: sanitizeFormulaV9Document(irData, hydratedBase),
              },
            }
          : hydratedBase;
        setPublicProfile(hydrated);
      } catch (err) {
        if (active) {
          setErrorMessage(
            err instanceof Error ? err.message : 'Não foi possível carregar esta vitrine.',
          );
        }
      } finally {
        if (active) {
          firstLoadRef.current = false;
          setLoading(false);
        }
      }
    }
    void loadPublicStore();
    return () => {
      active = false;
    };
  }, [lookupKey, targetSlug, isAdminPreview, reloadVersion]);

  useEffect(() => {
    if (!lookupKey || isAdminPreview) return;
    const events = typeof EventSource !== 'undefined'
      ? new EventSource(`/api/public/store/${encodeURIComponent(lookupKey)}/events`)
      : null;
    if (events) {
      events.onmessage = (event) => {
        try {
          const nextRevision = Number(JSON.parse(event.data)?.revision) || 0;
          if (nextRevision > publicationRevisionRef.current) setReloadVersion((current) => current + 1);
        } catch {}
      };
    }
    // Also detects a publish handled by another server instance.
    const poll = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const response = await fetch(`/api/public/store/${encodeURIComponent(lookupKey)}`, { cache: 'no-store' });
        if (!response.ok) return;
        const payload = await response.json();
        if (Number(payload?.publicationRevision) > publicationRevisionRef.current) {
          setReloadVersion((current) => current + 1);
        }
      } catch {}
    }, 20000);
    return () => { events?.close(); window.clearInterval(poll); };
  }, [lookupKey, isAdminPreview]);

  if (loading) {
    return (
      <main
        className="flex min-h-dvh w-full items-center justify-center bg-[#F8FAFC] p-6"
        role="status"
        aria-label="Carregando vitrine"
      >
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <SkeletonBlock className="h-6 w-44" />
          <SkeletonBlock className="h-4 w-64" />
          <SkeletonBlock className="h-32 w-full" rounded="xl" />
        </div>
      </main>
    );
  }

  if (errorMessage || !publicProfile) {
    return (
      <main className="flex min-h-dvh w-full items-center justify-center bg-[#F8FAFC] p-6">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <ShoppingBag className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-bold text-[#0F172A]">Vitrine indisponível</h1>
          <p className="text-sm text-slate-600">
            {errorMessage || 'Não foi possível localizar a vitrine solicitada.'}
          </p>
        </div>
      </main>
    );
  }

  return (
    <div data-testid="public-storefront-route" className="min-h-dvh w-full bg-[#F3F8FE] text-[#0F172A]">
      {isAdminPreview ? (
        <div
          data-testid="admin-storefront-preview-banner"
          className="sticky top-0 z-50 flex min-h-[40px] items-center justify-between gap-3 bg-[#DC2626] px-4 py-2 text-xs font-bold text-white shadow-sm"
        >
          <span>
            Prévia Administrativa · {isDraftStore ? 'Loja em Rascunho (ainda não publicada)' : 'Loja Publicada ao Vivo'}
          </span>
          <span className="font-mono text-[11px] opacity-90">{lookupKey}</span>
        </div>
      ) : null}
      <RouteErrorBoundary
        routeName="Vitrine Pública"
        onBack={() => {
          window.location.href = '/';
        }}
      >
        <LazyMotion features={domAnimation}>
          {cg1PublicHtml ? (
            <iframe
              data-testid="public-cg1-iframe"
              title={`Vitrine pública — ${publicProfile.business.name}`}
              srcDoc={cg1PublicHtml}
              sandbox="allow-scripts allow-popups allow-forms allow-same-origin"
              className="min-h-dvh w-full border-0 bg-white"
            />
          ) : (
            <CustomerStorefrontView
              profile={publicProfile}
              ownerId={lookupKey}
              mode="public"
            />
          )}
        </LazyMotion>
      </RouteErrorBoundary>
    </div>
  );
}
