import * as React from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Coins,
  Copy,
  Layers,
  MessageCircle,
  Minus,
  Moon,
  Plus,
  Send,
  ShoppingBag,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { toggleDocumentTheme, useDocumentDarkMode } from '@/utils/themeLogos';
import {
  buildDefaultMensagemMolde,
  formatCurrencyBRL,
  hydrateMensagemMolde,
  isValidProductionPhone,
  sanitizePhoneE164,
  type BusinessOrder,
  type BusinessProfile,
  type CatalogProduct,
  type StoreCoupon,
} from '@/schemas/profile.schema';
import type { WhatsappRuntimeStatus } from '@/hooks/useConnectionPhase';
import { FormulaTreeRenderer } from './FormulaTreeRenderer';
import { StorePagesExpansionModal } from './StorePagesExpansionModal';
import {
  sanitizeFormulaV9Document,
  type FormulaV9Document,
} from '@/schemas/formula-v9.schema';
import { ensureFormulaV9 } from '../../../../shared/formula-ir/neutral-fallback-v9.mjs';
import { authenticatedFetch } from '@/services/supabase-client';
import type { ProfileSnapshot } from '@/services/profile-service';
import {
  ActionButton,
  DrawerContainer,
  EmptyStateCard,
  ModalContainer,
  useToast,
} from '@/components/ui';
import {
  buildProductPlaceholderDataUri,
  buildWhatsappDirectUrl,
  copyTextToClipboard,
  resolveProductImageUrl,
  sanitizeProductForCustomerDisplay,
} from './storefront-utils';
import { ensureVitrineFontLoaded } from '@/utils/dynamic-vitrine-fonts';
import { validateAndOptimizeImageFile } from '@/utils/imageOptimize';
import { useCgStorefrontCompiler } from '@/hooks/useCgStorefrontCompiler';
import { listEditorialExtraPages } from './editorial-extra-pages';

export interface StoreCartItem {
  productId: string;
  sku: string;
  name: string;
  variation: string;
  priceCents: number;
  imageUrl: string;
  category: string;
  quantity: number;
  maxStock: number;
}

export interface CustomerStorefrontViewProps {
  profile: BusinessProfile;
  ownerId?: string;
  mode?: 'preview' | 'public';
  hidePreviewBanner?: boolean;
  isLoading?: boolean;
  runtimeStatus?: WhatsappRuntimeStatus | null;
  creditBalance?: number;
  onOpenCheckout?: () => void;
  onBackToAdmin?: () => void;
  onGoToOrders?: () => void;
  onProfileUpdated?: (snap: ProfileSnapshot) => void;
  onOrderCreated?: (order: BusinessOrder) => void;
  onUploadProductImage?: (productId: string, file: File) => void | Promise<void>;
  onUploadBrandAsset?: (slot: string, file: File) => void | Promise<void>;
}

function getCartStorageKey(profile: BusinessProfile, ownerId?: string): string {
  const key = ownerId || profile.publishedStore?.publicSlug || 'loja';
  return `cart_items_${key}`;
}

function loadPersistedCart(storageKey: string): StoreCartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoreCartItem =>
        Boolean(item) &&
        typeof item.productId === 'string' &&
        typeof item.name === 'string' &&
        Number.isFinite(item.priceCents) &&
        Number.isFinite(item.quantity) &&
        item.quantity >= 1,
    );
  } catch {
    return [];
  }
}

export function CustomerStorefrontView({
  profile,
  ownerId,
  mode = 'public',
  hidePreviewBanner = false,
  runtimeStatus,
  creditBalance: creditBalanceProp,
  onOpenCheckout,
  onBackToAdmin,
  onOrderCreated,
}: CustomerStorefrontViewProps) {
  const { showToast } = useToast();
  const storageKey = getCartStorageKey(profile, ownerId);

  const [cart, setCart] = React.useState<StoreCartItem[]>(() => loadPersistedCart(storageKey));
  const [detailProduct, setDetailProduct] = React.useState<CatalogProduct | null>(null);
  const [detailQty, setDetailQty] = React.useState(1);
  const [cartOpen, setCartOpen] = React.useState(false);
  const [lastDirectWaUrl, setLastDirectWaUrl] = React.useState<string>('');

  // Checkout fields
  const [customerName, setCustomerName] = React.useState('');
  const [customerPhone, setCustomerPhone] = React.useState('');
  const [deliveryType, setDeliveryType] = React.useState<'entrega' | 'retirada'>('entrega');
  const [deliveryNotes, setDeliveryNotes] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState<'pix' | 'credit_card' | 'cash'>('pix');
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [brokenImages, setBrokenImages] = React.useState<Record<string, boolean>>({});
  const [couponExpanded, setCouponExpanded] = React.useState(false);
  const [couponInput, setCouponInput] = React.useState('');
  const [appliedCoupon, setAppliedCoupon] = React.useState<StoreCoupon | null>(null);
  const [couponError, setCouponError] = React.useState('');
  const [checkoutError422, setCheckoutError422] = React.useState('');
  const [localStockBySku, setLocalStockBySku] = React.useState<Record<string, number>>({});
  const initialSkuHandledRef = React.useRef(false);

  const qrOriginTag = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    const raw =
      new URLSearchParams(window.location.search).get('origem') ||
      new URLSearchParams(window.location.search).get('qr') ||
      '';
    return raw.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  }, []);

  React.useEffect(() => {
    setCart(loadPersistedCart(storageKey));
  }, [storageKey]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, storageKey]);

  const [expansionModalOpen, setExpansionModalOpen] = React.useState(false);
  const [creditBalance, setCreditBalance] = React.useState<number | null>(
    typeof creditBalanceProp === 'number' ? creditBalanceProp : null,
  );
  const [activePageSlug, setActivePageSlug] = React.useState<string>(() => {
    if (typeof window === 'undefined') return 'home';
    const q = new URLSearchParams(window.location.search).get('page');
    return q ? q.trim().toLowerCase() : 'home';
  });
  const [patchedFormulaOverride, setPatchedFormulaOverride] = React.useState<FormulaV9Document | null>(null);
  const storefrontMainRef = React.useRef<HTMLElement | null>(null);
  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const slotFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pendingUploadSlotRef = React.useRef<string>('');
  const canUseAiModify = mode === 'preview' || Boolean(onBackToAdmin);
  const {
    stateDoc: cg1State,
    loading: cgLoading,
    compiling: cgCompiling,
    generateSlot,
    uploadSlot,
  } = useCgStorefrontCompiler(mode === 'preview', ownerId);
  const [forceInstantFallback, setForceInstantFallback] = React.useState(false);
  const rawCg1Html = React.useMemo(() => {
    const mainHtml =
      mode === 'public'
        ? cg1State?.htmlPublic || ''
        : cg1State?.htmlEditor || cg1State?.htmlPublic || '';
    const raw = activePageSlug === 'home'
      ? mainHtml
      : cg1State?.extraPages?.[`${activePageSlug}.html`] || mainHtml;
    if (!raw || typeof window === 'undefined') return raw;
    try {
      return raw.replace(
        /(src=["'])(\/api\/store-molde\/)/gi,
        `$1${window.location.origin}$2`,
      );
    } catch {
      return raw;
    }
  }, [activePageSlug, cg1State?.extraPages, cg1State?.htmlEditor, cg1State?.htmlPublic, mode]);
  const showCg1Iframe = Boolean(rawCg1Html) && !forceInstantFallback;

  React.useEffect(() => {
    if (!showCg1Iframe) return;
    const onIframeMessage = (ev: MessageEvent) => {
      if (
        typeof window !== 'undefined' &&
        ev.origin &&
        ev.origin !== 'null' &&
        ev.origin !== window.location.origin
      ) {
        return;
      }
      const d = ev?.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'cg:route-changed' && typeof d.routeId === 'string') {
        setActivePageSlug(String(d.routeId || 'home'));
      } else if (d.type === 'cg:slot-action' && typeof d.slotId === 'string') {
        if (d.action === 'upload') {
          pendingUploadSlotRef.current = d.slotId;
          slotFileInputRef.current?.click();
        } else if (d.action === 'generate') {
          void generateSlot(d.slotId).then((res) => {
            if (res) {
              showToast({
                type: 'success',
                message: 'Foto do espaço atualizada com sucesso!',
                durationMs: 2600,
              });
            }
          });
        }
      } else if (d.type === 'cg:whatsapp-checkout' && d.url) {
        showToast({
          type: 'success',
          message: 'Pedido preparado para envio no WhatsApp!',
          durationMs: 2600,
        });
      }
    };
    window.addEventListener('message', onIframeMessage);
    return () => window.removeEventListener('message', onIframeMessage);
  }, [generateSlot, showCg1Iframe, showToast]);

  React.useEffect(() => {
    if (!canUseAiModify) return;
    let active = true;
    authenticatedFetch('/api/credits/balance')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && typeof d.balance === 'number') setCreditBalance(d.balance);
      })
      .catch(() => null);

    const onCreditsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ balanceAfter?: number; balance?: number }>).detail;
      const nextBal =
        typeof detail?.balanceAfter === 'number'
          ? detail.balanceAfter
          : typeof detail?.balance === 'number'
            ? detail.balance
            : null;
      if (nextBal !== null && active) {
        setCreditBalance(nextBal);
      }
    };
    window.addEventListener('companygen:credits-updated', onCreditsUpdated);
    return () => {
      active = false;
      window.removeEventListener('companygen:credits-updated', onCreditsUpdated);
    };
  }, [canUseAiModify, expansionModalOpen]);

  React.useEffect(() => {
    if (typeof creditBalanceProp === 'number') {
      setCreditBalance(creditBalanceProp);
    }
  }, [creditBalanceProp]);

  const baseFormulaStamp = String(
    (profile as unknown as { storefrontFormula?: { updatedAt?: string } })?.storefrontFormula?.updatedAt ||
      profile.business?.name ||
      '',
  );

  React.useEffect(() => {
    setPatchedFormulaOverride(null);
  }, [baseFormulaStamp]);

  const activeFormulaV9 = React.useMemo<FormulaV9Document>(
    () =>
      sanitizeFormulaV9Document(
        patchedFormulaOverride || ensureFormulaV9(profile),
        profile,
      ) as FormulaV9Document,
    [patchedFormulaOverride, profile],
  );

  React.useEffect(() => {
    const f =
      activeFormulaV9?.designTokens?.fontStyle ||
      String(activeFormulaV9?.atomicBlueprint?.brandTokens?.headingFont || '') ||
      String(activeFormulaV9?.atomicBlueprint?.brandTokens?.fontFamily || '');
    if (f) {
      void ensureVitrineFontLoaded(f);
    }
  }, [activeFormulaV9]);

  const subpagesList = React.useMemo(
    () => (Array.isArray(activeFormulaV9.pages) ? activeFormulaV9.pages.filter((p) => p && !p.isHome) : []),
    [activeFormulaV9.pages],
  );

  const activeSubpage = React.useMemo(
    () => (activePageSlug === 'home' ? null : subpagesList.find((p) => p.slug === activePageSlug) || null),
    [activePageSlug, subpagesList],
  );

  const visibleFormulaV9 = React.useMemo<FormulaV9Document>(() => {
    if (!activeSubpage) return activeFormulaV9;
    const { atomicBlueprint: _homeBlueprint, ...restActive } = activeFormulaV9;
    return {
      ...restActive,
      sections: Array.isArray(activeSubpage.sections) && activeSubpage.sections.length > 0 ? activeSubpage.sections : activeFormulaV9.sections,
      ...(activeSubpage.atomicBlueprint ? { atomicBlueprint: activeSubpage.atomicBlueprint } : {}),
    };
  }, [activeFormulaV9, activeSubpage]);

  const brandName = profile.business?.name?.trim() || 'Minha Loja';
  const brandColor = profile.brand?.primaryColor || '#0B4DB8';
  const storePhone = sanitizePhoneE164(
    runtimeStatus?.numeroBot ||
      runtimeStatus?.phoneE164 ||
      profile.whatsapp?.phoneE164 ||
      profile.whatsapp?.displayPhone ||
      '',
  );
  const hasStorePhone = isValidProductionPhone(storePhone) || storePhone.length >= 10;

  const activeProducts = React.useMemo(
    () =>
      (profile.catalog?.products ?? [])
        .filter((p) => p.active !== false || p.autoPausedOutOfStock === true)
        .map((p) => {
          const override = localStockBySku[p.sku.toUpperCase()];
          if (override === undefined) return p;
          return {
            ...p,
            stock: override,
            active: override > 0 ? p.active : false,
            autoPausedOutOfStock: override <= 0 ? true : p.autoPausedOutOfStock,
          };
        }),
    [localStockBySku, profile.catalog?.products],
  );

  React.useEffect(() => {
    if (initialSkuHandledRef.current || typeof window === 'undefined') return;
    const itemParam = new URLSearchParams(window.location.search)
      .get('item')
      ?.trim()
      .toUpperCase();
    if (!itemParam || activeProducts.length === 0) return;
    const matched = activeProducts.find((p) => p.sku.toUpperCase() === itemParam);
    if (matched) {
      initialSkuHandledRef.current = true;
      setDetailProduct(matched);
      setDetailQty(1);
    }
  }, [activeProducts]);

  const activeCoupons = React.useMemo(
    () =>
      (Array.isArray(profile.coupons) ? profile.coupons : []).filter(
        (c) =>
          c &&
          c.active !== false &&
          (!c.expiresAt || !Number.isFinite(Date.parse(c.expiresAt)) || Date.parse(c.expiresAt) >= Date.now()),
      ),
    [profile.coupons],
  );

  React.useEffect(() => {
    if (appliedCoupon) {
      const stillValid = activeCoupons.find((c) => c.code === appliedCoupon.code);
      if (!stillValid) setAppliedCoupon(null);
      else if (stillValid.discountPercent !== appliedCoupon.discountPercent) {
        setAppliedCoupon(stillValid);
      }
    }
  }, [activeCoupons, appliedCoupon]);

  const totalItemsCount = React.useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const totalCents = React.useMemo(
    () => cart.reduce((sum, item) => sum + item.priceCents * item.quantity, 0),
    [cart],
  );

  const couponDiscountCents = React.useMemo(() => {
    if (!appliedCoupon || totalCents <= 0) return 0;
    return Math.round((totalCents * Math.min(90, Math.max(1, appliedCoupon.discountPercent))) / 100);
  }, [appliedCoupon, totalCents]);

  const afterCouponCents = Math.max(0, totalCents - couponDiscountCents);

  const shippingFixedFeeCents = Math.max(
    0,
    Number(profile.shipping?.fixedFeeCents ?? profile.delivery?.defaultFeeCents ?? 0),
  );
  const shippingFreeThresholdCents = Math.max(
    0,
    Number(profile.shipping?.freeShippingThresholdCents ?? 0),
  );
  const pickupAvailable =
    profile.shipping?.pickupAvailable !== undefined
      ? Boolean(profile.shipping.pickupAvailable)
      : profile.delivery?.pickupEnabled !== false;

  React.useEffect(() => {
    if (!pickupAvailable && deliveryType === 'retirada') {
      setDeliveryType('entrega');
    }
  }, [pickupAvailable, deliveryType]);

  const qualifiesForFreeShipping =
    deliveryType === 'entrega' &&
    shippingFreeThresholdCents > 0 &&
    afterCouponCents >= shippingFreeThresholdCents;

  const activeShippingCents = React.useMemo(() => {
    if (deliveryType !== 'entrega' || profile.delivery?.deliveryEnabled === false) return 0;
    if (qualifiesForFreeShipping) return 0;
    return shippingFixedFeeCents;
  }, [deliveryType, profile.delivery?.deliveryEnabled, qualifiesForFreeShipping, shippingFixedFeeCents]);

  const pixDiscountPercent = Math.max(0, Number(profile.payment?.pixDiscountPercent || 0));
  const pixDiscountCents =
    paymentMethod === 'pix' && pixDiscountPercent > 0
      ? Math.round((afterCouponCents * pixDiscountPercent) / 100)
      : 0;
  const grandTotalCents = Math.max(0, afterCouponCents - pixDiscountCents) + activeShippingCents;

  function handleApplyCoupon() {
    const clean = couponInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) {
      setCouponError('Digite o código do cupom.');
      return;
    }
    const found = activeCoupons.find((c) => c.code === clean);
    if (!found) {
      setCouponError('Cupom inválido, pausado ou expirado.');
      return;
    }
    setCouponError('');
    setAppliedCoupon(found);
    setCouponInput('');
    showToast({
      type: 'success',
      message: `Cupom ${found.code} (-${found.discountPercent}%) aplicado na sacola!`,
      durationMs: 2600,
    });
  }

  function getImageSrc(product: { id: string; imageUrl?: string; name: string; category?: string }) {
    if (brokenImages[product.id]) {
      return buildProductPlaceholderDataUri(product.name, product.category || 'Loja', brandColor);
    }
    return resolveProductImageUrl(
      product.imageUrl,
      product.name,
      product.category || 'Loja',
      brandColor,
    );
  }

  function handleOpenDetail(product: CatalogProduct) {
    setDetailProduct(product);
    setDetailQty(1);
  }

  function handleAddToCart(product: CatalogProduct, quantity: number) {
    if (Number(product.stock ?? 10) <= 0) {
      showToast({
        type: 'amber',
        message: `"${product.name}" está esgotado no momento.`,
        durationMs: 2600,
      });
      return;
    }
    const cleanQty = Math.max(1, quantity);
    const display = sanitizeProductForCustomerDisplay(product);
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.productId === product.id);
      if (idx >= 0) {
        const next = [...prev];
        const max = Math.max(1, product.stock || 99);
        next[idx] = {
          ...next[idx],
          quantity: Math.min(max, next[idx].quantity + cleanQty),
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: display.name,
          variation: display.variation,
          priceCents: display.priceCents,
          imageUrl: display.imageUrl,
          category: display.category,
          quantity: cleanQty,
          maxStock: Math.max(1, product.stock || 99),
        },
      ];
    });

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {}
    }

    const wasDetailOpen = Boolean(detailProduct);
    setDetailProduct(null);
    if (wasDetailOpen) {
      setCartOpen(true);
    }
  }

  function handleUpdateCartQty(productId: string, nextQty: number) {
    if (nextQty < 1) return;
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, quantity: Math.min(item.maxStock || 99, nextQty) }
          : item,
      ),
    );
  }

  function handleRemoveCartItem(itemToRemove: StoreCartItem) {
    setCart((prev) => prev.filter((item) => item.productId !== itemToRemove.productId));
    showToast({
      type: 'amber',
      message: `"${itemToRemove.name}" removido da sacola.`,
      durationMs: 5000,
      actionLabel: 'Desfazer',
      onUndo: () => {
        setCart((prev) => {
          if (prev.some((i) => i.productId === itemToRemove.productId)) return prev;
          return [...prev, itemToRemove];
        });
      },
    });
  }

  const cleanCustomerName = customerName.trim();
  const cleanCustomerPhoneDigits = customerPhone.replace(/\D/g, '');
  // GATE SUPREMO: nunca bloquear envio ao WhatsApp por falta de nome/telefone/endereço
  const isCheckoutReady = cart.length > 0 && !isSubmitting;

  function buildOrderWhatsappText(orderRef?: string): string {
    const firstCart = cart[0];
    const matchedFirst = firstCart
      ? activeProducts.find((p) => p.id === firstCart.productId)
      : undefined;
    const baseTemplate =
      cart.length === 1 && matchedFirst
        ? hydrateMensagemMolde(
            matchedFirst.mensagemMolde || buildDefaultMensagemMolde(matchedFirst, brandName),
            matchedFirst,
            { quantity: firstCart.quantity, storeName: brandName },
          )
        : '';

    const lines = [
      baseTemplate || `Olá, *${brandName}*! Gostaria de fazer um pedido:`,
      orderRef ? `Pedido: *#${orderRef}*` : '',
      ...(cart.length > 1
        ? [
            '',
            ...cart.map(
              (item) =>
                `• ${item.quantity}x ${item.name}${item.variation && item.variation !== 'Padrão' ? ` (${item.variation})` : ''} — ${formatCurrencyBRL(item.priceCents * item.quantity)}`,
            ),
            activeShippingCents > 0 ? `Taxa de entrega local: ${formatCurrencyBRL(activeShippingCents)}` : '',
            '',
            `*Total: ${formatCurrencyBRL(grandTotalCents)}*`,
          ]
        : [
            activeShippingCents > 0 ? `Taxa de entrega local: ${formatCurrencyBRL(activeShippingCents)}` : '',
            `Total: *${formatCurrencyBRL(grandTotalCents)}*`,
          ]),
      cleanCustomerName ? `Nome: ${cleanCustomerName}` : '',
      customerPhone.trim() ? `WhatsApp: ${customerPhone.trim()}` : '',
      `Recebimento: ${deliveryType === 'retirada' ? 'Retirar na loja' : 'Entrega'}`,
      deliveryNotes.trim() ? `Obs/Endereço: ${deliveryNotes.trim()}` : '',
      `Pagamento: ${paymentMethod === 'pix' ? 'Pix' : paymentMethod === 'credit_card' ? 'Cartão' : 'Dinheiro'}`,
      appliedCoupon ? `Cupom aplicado: ${appliedCoupon.code} (-${appliedCoupon.discountPercent}%)` : '',
      qrOriginTag ? `Origem QR: ${qrOriginTag}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  }

  function openWhatsappSync(text: string): string {
    if (hasStorePhone) {
      const waUrl = buildWhatsappDirectUrl(storePhone, text);
      if (waUrl) {
        setLastDirectWaUrl(waUrl);
        if (typeof window !== 'undefined') {
          window.open(waUrl, '_blank', 'noopener,noreferrer');
        }
        return waUrl;
      }
    }
    return '';
  }

  async function handleSubmitOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!isCheckoutReady) return;

    // 1) GATE SUPREMO: Dispara link wa.me SINCRONAMENTE no gesto do cliente, sem bloquear por endereço/cadastro
    const immediateMessage = buildOrderWhatsappText();
    const waUrl = openWhatsappSync(immediateMessage);
    if (!waUrl) {
      await copyTextToClipboard(immediateMessage);
    }

    setCheckoutError422('');
    setIsSubmitting(true);
    try {
      const response = await authenticatedFetch(
        '/api/orders',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: cleanCustomerName || 'Cliente Vitrine',
            customerPhone: cleanCustomerPhoneDigits ? sanitizePhoneE164(cleanCustomerPhoneDigits) : '',
            paymentMethod,
            deliveryAddress: {
              mode: deliveryType,
              notes: deliveryNotes.trim(),
            },
            deliveryType,
            couponCode: appliedCoupon?.code || undefined,
            shippingCents: activeShippingCents,
            items: cart.map((item) => ({
              sku: item.sku,
              name: item.name,
              variation: item.variation,
              qty: item.quantity,
            })),
          }),
        },
        ownerId,
      );

      const raw = await response.json().catch(() => ({}));
      if (response.status === 422) {
        const errMsg = String(
          raw?.error || 'Verifique a disponibilidade dos itens ou o cupom aplicado.',
        );
        setCheckoutError422(errMsg);
        showToast({
          type: 'error',
          message: errMsg,
          durationMs: 4200,
        });
        return;
      }
      if (!response.ok || !raw.order) {
        throw new Error(raw.error || 'Falha ao enviar pedido.');
      }

      const createdOrder = raw.order as BusinessOrder;
      onOrderCreated?.(createdOrder);

      const nextStockPatch: Record<string, number> = {};
      for (const ordered of cart) {
        const skuUpper = String(ordered.sku || '').trim().toUpperCase();
        if (!skuUpper) continue;
        const matchedProd = activeProducts.find((p) => p.sku.toUpperCase() === skuUpper);
        const currentQty = Number.isFinite(matchedProd?.stock) ? Number(matchedProd!.stock) : 10;
        nextStockPatch[skuUpper] = Math.max(0, currentQty - ordered.quantity);
      }
      if (Object.keys(nextStockPatch).length > 0) {
        setLocalStockBySku((prev) => ({ ...prev, ...nextStockPatch }));
      }

      setCart([]);
      setAppliedCoupon(null);
      setCheckoutError422('');
      setCartOpen(false);
      showToast({
        type: 'success',
        message: waUrl
          ? `Pedido #${createdOrder.order_ref} salvo e link wa.me aberto para o WhatsApp conectado!`
          : `Pedido #${createdOrder.order_ref} salvo com sucesso!`,
        durationMs: 4000,
      });
    } catch {
      showToast({
        type: 'amber',
        message: waUrl
          ? 'Link do WhatsApp gerado! Pedido salvo em modo offline para atendimento direto.'
          : 'Resumo do pedido copiado para você enviar no WhatsApp!',
        durationMs: 4000,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  const detailSanitized = detailProduct ? sanitizeProductForCustomerDisplay(detailProduct) : null;
  const appIsDark = useDocumentDarkMode();
  const activeThemeMode = appIsDark ? 'dark' : 'light';
  const isOwnerQueryPreview =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('ownerPreview') === '1';
  const showOwnerPreviewBar = (mode === 'preview' || isOwnerQueryPreview) && !hidePreviewBanner;

  const floatingPages = React.useMemo(() => {
    const normalizeSlug = (raw: string) =>
      String(raw || 'home')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'home';
    const cgPages = Array.isArray(cg1State?.pages) ? cg1State.pages : [];
    const editorialPages = listEditorialExtraPages(cg1State);
    if (showCg1Iframe && editorialPages.length > 0) return [{ slug: 'home', title: 'Principal' }, ...editorialPages];
    if (showCg1Iframe && cgPages.length > 0) {
      const seen = new Set<string>(['home']);
      const list = [{ slug: 'home', title: 'Principal' }];
      for (const pg of cgPages) {
        const s = normalizeSlug(String(pg.slug || pg.id || ''));
        if (!s || seen.has(s)) continue;
        seen.add(s);
        list.push({ slug: s, title: String(pg.title || pg.slug || 'Página') });
      }
      return list;
    }
    return [
      { slug: 'home', title: 'Principal' },
      ...subpagesList.map((pg) => ({
        slug: normalizeSlug(String(pg.slug || 'pagina')),
        title: String(pg.title || pg.slug || 'Página'),
      })),
    ];
  }, [cg1State, showCg1Iframe, subpagesList]);

  const handleSelectStorePage = (slug: string) => {
    const clean = slug || 'home';
    setActivePageSlug(clean);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (clean === 'home') url.searchParams.delete('page');
      else url.searchParams.set('page', clean);
      window.history.replaceState({}, '', url.toString());
    }
    if (showCg1Iframe && !cg1State?.extraPages?.[`${clean}.html`] && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({ type: 'cg:navigate-route', routeId: clean }, '*');
    }
  };

  const [activeVitrineModal, setActiveVitrineModal] = React.useState<'none' | 'pages' | 'share'>('none');
  const vitrineNavRef = React.useRef<HTMLElement | null>(null);
  const vitrineBtnRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const vitrineModalRef = React.useRef<HTMLDivElement | null>(null);

  const toggleVitrineModal = React.useCallback((modalId: 'pages' | 'share') => {
    setActiveVitrineModal((prev) => (prev === modalId ? 'none' : modalId));
  }, []);

  React.useEffect(() => {
    if (activeVitrineModal === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveVitrineModal('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeVitrineModal]);

  const formattedTokens =
    typeof creditBalance === 'number'
      ? Number.isInteger(creditBalance)
        ? String(creditBalance)
        : creditBalance.toFixed(1).replace('.', ',')
      : '0';

  const publicStoreLink = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    if (!profile.publishedStore?.published || !profile.publishedStore.publicSlug) return '';
    const rawSlug = profile.publishedStore.publicSlug;
    const u = new URL(window.location.origin);
    if (rawSlug) {
      u.pathname = `/l/${encodeURIComponent(rawSlug)}`;
    } else if (ownerId) {
      u.searchParams.set('view', 'store');
      u.searchParams.set('u', ownerId);
    }
    if (activePageSlug && activePageSlug !== 'home') {
      u.searchParams.set('page', activePageSlug);
    }
    return u.toString();
  }, [activePageSlug, ownerId, profile.business?.name, profile.publishedStore?.publicSlug]);

  return (
    <div
      data-testid="tela-40-v5-storefront"
      data-theme-mode={activeThemeMode}
      className="min-h-full bg-[#F8FAFC] text-[#0F172A]"
    >
      {/* Barra Central Flutuante Unificada da Vitrine (mesma linguagem visual da barra principal do app) */}
      {showOwnerPreviewBar ? (
        <div className="sticky top-0 z-50 mx-auto flex w-full max-w-[1360px] flex-col items-center px-3 pt-3 pb-1">
          <nav
            ref={vitrineNavRef}
            data-testid="vitrine-left-nav"
            aria-label="Controles centrais da vitrine"
            className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-[#CBD5E1] bg-white p-1.5 text-[#09090B] shadow-[0_10px_30px_rgba(15,23,42,0.10)] dark:border-white/15 dark:bg-[#18181B] dark:text-white dark:shadow-[0_16px_42px_rgba(0,0,0,0.48)]"
          >
            {onBackToAdmin ? (
              <>
                <button
                  type="button"
                  data-testid="storefront-back-admin-btn"
                  aria-label="Voltar ao Painel"
                  onClick={onBackToAdmin}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                  <span>Minha Loja</span>
                </button>
                <span className="h-4 w-px shrink-0 bg-[#E2E8F0] dark:bg-white/15" aria-hidden="true" />
              </>
            ) : null}

            <button
              ref={(el) => {
                vitrineBtnRefs.current.pages = el;
              }}
              type="button"
              data-testid="vitrine-nav-btn-pages"
              aria-label="Telas da Vitrine"
              aria-expanded={activeVitrineModal === 'pages'}
              onClick={() => toggleVitrineModal('pages')}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold transition-colors ${
                activeVitrineModal === 'pages'
                  ? 'bg-[#09090B] text-white dark:bg-white dark:text-[#09090B]'
                  : 'text-[#09090B] hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10'
              }`}
            >
              <Layers className="size-3.5" aria-hidden="true" />
              <span>Telas ({floatingPages.length})</span>
            </button>

            {canUseAiModify ? (
              <button
                type="button"
                data-testid="open-expansion-modal-btn"
                aria-label="Criar Nova Tela"
                onClick={() => {
                  setActiveVitrineModal('none');
                  setExpansionModalOpen(true);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold text-[#2563EB] transition-colors hover:bg-[#EFF6FF] dark:text-blue-400 dark:hover:bg-white/10"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Nova Tela</span>
              </button>
            ) : null}

            <button
              ref={(el) => {
                vitrineBtnRefs.current.share = el;
              }}
              type="button"
              data-testid="vitrine-nav-btn-share"
              aria-label="Link Público e Créditos"
              aria-expanded={activeVitrineModal === 'share'}
              onClick={() => toggleVitrineModal('share')}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold transition-colors ${
                activeVitrineModal === 'share'
                  ? 'bg-[#09090B] text-white dark:bg-white dark:text-[#09090B]'
                  : 'text-[#059669] hover:bg-emerald-50 dark:text-[#10B981] dark:hover:bg-white/10'
              }`}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              <span>Link Público</span>
            </button>

            {creditBalance !== null ? (
              <button
                type="button"
                data-testid="storefront-tokens-pill-btn"
                onClick={() => {
                  setActiveVitrineModal('none');
                  onOpenCheckout?.();
                }}
                title="Saldo de créditos IA"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] font-semibold tabular-nums text-[#09090B] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-white/10"
              >
                <Coins className="size-3.5 text-[#2563EB] dark:text-emerald-400" aria-hidden="true" />
                <span>{formattedTokens} cr</span>
              </button>
            ) : null}

            <button
              type="button"
              data-testid="storefront-theme-toggle-btn"
              onClick={() => toggleDocumentTheme()}
              aria-label={appIsDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              title={appIsDark ? 'Tema Claro' : 'Tema Escuro'}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-transparent text-[#09090B] transition-colors hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10"
            >
              {appIsDark ? <Sun className="size-3.5" aria-hidden="true" /> : <Moon className="size-3.5" aria-hidden="true" />}
            </button>
          </nav>

          {activeVitrineModal !== 'none' && (
            <div
              aria-hidden="true"
              data-testid="vitrine-docked-backdrop"
              onClick={() => setActiveVitrineModal('none')}
              className="fixed inset-0 z-40 bg-transparent"
            />
          )}

          <AnimatePresence mode="wait">
            {activeVitrineModal !== 'none' && (
              <m.div
                key={activeVitrineModal}
                ref={vitrineModalRef}
                role="dialog"
                data-testid={`vitrine-docked-modal-${activeVitrineModal}`}
                aria-label={activeVitrineModal === 'pages' ? 'Telas da Vitrine' : 'Link Público e Créditos'}
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
                className="relative z-50 mt-2 flex w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-[22px] border border-[#CBD5E1] bg-white text-[#09090B] shadow-[0_18px_46px_rgba(15,23,42,0.18)] dark:border-white/15 dark:bg-[#18181B] dark:text-white"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3 dark:border-white/10">
                  <div className="flex min-w-0 items-center gap-2">
                    {activeVitrineModal === 'pages' ? (
                      <Layers className="size-4 shrink-0 text-[#2563EB] dark:text-[#10B981]" aria-hidden="true" />
                    ) : (
                      <Copy className="size-4 shrink-0 text-[#059669] dark:text-[#10B981]" aria-hidden="true" />
                    )}
                    <h2 className="truncate text-sm font-extrabold">
                      {activeVitrineModal === 'pages' ? `Telas (${floatingPages.length})` : 'Link & Créditos'}
                    </h2>
                  </div>
                  <button
                    type="button"
                    data-testid="vitrine-docked-modal-close"
                    aria-label="Fechar"
                    onClick={() => setActiveVitrineModal('none')}
                    className="inline-flex size-8 items-center justify-center rounded-full bg-transparent text-[#09090B] hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="max-h-[60vh] overflow-y-auto p-4 space-y-2.5">
                  {activeVitrineModal === 'pages' ? (
                    <>
                      <div className="space-y-1.5" data-testid="storefront-floating-top-pill">
                        {floatingPages.map((pg) => {
                          const isActive = activePageSlug === pg.slug;
                          return (
                            <button
                              key={pg.slug}
                              type="button"
                              data-testid={`page-switch-${pg.slug}`}
                              aria-current={isActive ? 'page' : undefined}
                              onClick={() => {
                                handleSelectStorePage(pg.slug);
                                setActiveVitrineModal('none');
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                                isActive
                                  ? 'border-[#09090B] bg-[#09090B] text-white dark:border-white dark:bg-white dark:text-[#09090B]'
                                  : 'border-[#CBD5E1] bg-white text-[#09090B] hover:bg-slate-50 dark:border-white/15 dark:bg-[#222226] dark:text-white'
                              }`}
                            >
                              <span className="min-w-0 truncate">{pg.title}</span>
                              {isActive ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                            </button>
                          );
                        })}
                      </div>

                      {canUseAiModify ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveVitrineModal('none');
                            setExpansionModalOpen(true);
                          }}
                          className="mt-2 flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#2563EB] px-3 text-xs font-extrabold text-[#2563EB] hover:bg-blue-50 dark:text-blue-400"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                          <span>Adicionar Nova Tela</span>
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <div className="space-y-3">
                      {publicStoreLink ? (
                        <div className="space-y-2">
                          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                            Link desta página
                          </span>
                          <p className="break-all rounded-xl border border-[#CBD5E1] bg-slate-50 px-3 py-2 font-mono text-[11px] font-semibold text-[#09090B] dark:border-white/15 dark:bg-[#222226] dark:text-slate-200">
                            {publicStoreLink}
                          </p>
                          <button
                            type="button"
                            data-testid="owner-preview-copy-link"
                            onClick={() => {
                              void copyTextToClipboard(publicStoreLink);
                              showToast({
                                type: 'success',
                                message: 'Link da vitrine copiado!',
                                durationMs: 2600,
                              });
                            }}
                            className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#09090B] px-3 text-xs font-extrabold text-white hover:bg-[#18181B] dark:bg-white dark:text-[#09090B]"
                          >
                            <Copy className="size-3.5" aria-hidden="true" />
                            <span>Copiar Link Público</span>
                          </button>
                        </div>
                      ) : <p className="text-xs text-slate-600">Publique a vitrine em Minha Loja para liberar o link público.</p>}
                    </div>
                  )}
                </div>
              </m.div>
            )}
          </AnimatePresence>
        </div>
      ) : null}

      {/* Faixa Banner de Link WhatsApp Gerado (GATE SUPREMO) */}
      {lastDirectWaUrl ? (
        <div
          data-testid="storefront-wa-direct-banner"
          className="border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 text-emerald-950"
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold sm:text-sm">
              Mensagem pronta para o WhatsApp conectado da loja:
            </span>
            <a
              data-testid="storefront-wa-direct-link"
              href={lastDirectWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#16A34A] px-3.5 text-xs font-bold text-white hover:bg-[#15803D]"
            >
              <MessageCircle className="size-4" />
              Abrir no WhatsApp (wa.me)
            </a>
          </div>
        </div>
      ) : null}

      {/* Vitrine CG1 Compilada (GLM V4 Art Director) */}
      <main
        ref={storefrontMainRef}
        role="region"
        aria-label="Catálogo da Vitrine"
        className="w-full"
      >
        <input
          ref={slotFileInputRef}
          type="file"
          data-testid="cg1-slot-file-input"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="sr-only"
          onChange={async (ev) => {
            const file = ev.target.files?.[0];
            const slotId = pendingUploadSlotRef.current;
            ev.target.value = '';
            if (!file || !slotId) return;
            try {
              const optimized = await validateAndOptimizeImageFile(file, {
                maxDimension: 1200,
                quality: 0.85,
              });
              const res = await uploadSlot(slotId, optimized.dataUrl);
              if (res) {
                showToast({
                  type: 'success',
                  message: 'Foto aplicada na vitrine com sucesso!',
                  durationMs: 2600,
                });
              } else {
                showToast({
                  type: 'error',
                  message: 'Não foi possível enviar esta imagem agora. Tente novamente.',
                  durationMs: 3200,
                });
              }
            } catch (err) {
              showToast({
                type: 'error',
                message: err instanceof Error ? err.message : 'Formato de imagem inválido.',
                durationMs: 3200,
              });
            }
          }}
        />
        {showCg1Iframe ? (
          <iframe
            ref={iframeRef}
            data-testid="cg1-compiled-iframe"
            title={`Vitrine ${brandName}`}
            srcDoc={rawCg1Html}
            sandbox="allow-scripts allow-popups allow-forms allow-modals allow-same-origin"
            className="min-h-[calc(100dvh-76px)] w-full border-0 bg-white"
          />
        ) : (cgLoading || cgCompiling) && !forceInstantFallback ? (
          <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="size-8 animate-spin rounded-full border-2 border-[#09090B] border-t-transparent dark:border-white dark:border-t-transparent" />
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Carregando sua vitrine...
            </p>
            <button
              type="button"
              onClick={() => setForceInstantFallback(true)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-slate-50"
            >
              Abrir visualização rápida agora
            </button>
          </div>
        ) : (
          <FormulaTreeRenderer
            formulaV9={visibleFormulaV9}
            profile={profile}
            products={activeProducts}
            cartCount={totalItemsCount}
            onOpenCart={() => setCartOpen(true)}
            onAddToCart={(product, qty = 1) => handleAddToCart(product, qty)}
            onSelectProductDetail={(product) => handleOpenDetail(product)}
            onDirectWhatsappSend={(message) => {
              const url = openWhatsappSync(message);
              if (!url) {
                void copyTextToClipboard(message);
                showToast({
                  type: 'amber',
                  message: 'Mensagem copiada! Conecte o número do WhatsApp nos Ajustes/WhatsApp.',
                  durationMs: 3200,
                });
              } else {
                showToast({
                  type: 'success',
                  message: 'Link wa.me gerado para o WhatsApp conectado da loja!',
                  durationMs: 3200,
                });
              }
            }}
          />
        )}
      </main>

      {/* Barra Flutuante da Sacola (Mobile + Desktop) */}
      {totalItemsCount > 0 ? (
        <div
          data-testid="storefront-floating-bag-bar"
          className="fixed inset-x-4 bottom-4 z-30 mx-auto max-w-md md:left-auto md:right-6 md:w-auto md:min-w-[290px]"
        >
          <ActionButton
            variant="success"
            size={50}
            fullWidth
            leftIcon={<ShoppingBag className="size-5" />}
            onClick={() => setCartOpen(true)}
          >
            Ver Sacola ({totalItemsCount}) · {formatCurrencyBRL(grandTotalCents)}
          </ActionButton>
        </div>
      ) : null}

      {/* Modal de Detalhes do Produto */}
      <ModalContainer
        open={Boolean(detailProduct)}
        onOpenChange={(open) => {
          if (!open) setDetailProduct(null);
        }}
        maxWidth="lg"
        mobileHeight="90%"
        title={detailSanitized?.name || 'Detalhes do Produto'}
        description={detailSanitized ? `${detailSanitized.category} · ${detailSanitized.variation}` : undefined}
        footer={
          detailProduct ? (
            <div className="flex flex-col gap-2.5 sm:flex-row">
              {hasStorePhone ? (
                <ActionButton
                  variant="secondary"
                  size={48}
                  leftIcon={<MessageCircle className="size-4 text-[#16A34A]" />}
                  onClick={() => {
                    const msg = hydrateMensagemMolde(
                      detailProduct.mensagemMolde || buildDefaultMensagemMolde(detailProduct, brandName),
                      detailProduct,
                      { quantity: detailQty, storeName: brandName },
                    );
                    openWhatsappSync(msg);
                  }}
                >
                  Enviar no WhatsApp
                </ActionButton>
              ) : null}
              <ActionButton
                variant="primary"
                size={50}
                className="flex-1 min-w-0"
                disabled={detailQty < 1}
                rightIcon={<ShoppingBag className="size-4" />}
                onClick={() => handleAddToCart(detailProduct, detailQty)}
              >
                Adicionar à Sacola · {formatCurrencyBRL(detailProduct.priceCents * detailQty)}
              </ActionButton>
            </div>
          ) : null
        }
      >
        {detailProduct && detailSanitized ? (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
              <img
                src={getImageSrc(detailSanitized)}
                alt={detailSanitized.name}
                onError={() =>
                  setBrokenImages((prev) => ({ ...prev, [detailProduct.id]: true }))
                }
                className="aspect-square max-h-72 w-full object-cover"
              />
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-2xl font-bold text-[#0F172A]">
                  {formatCurrencyBRL(detailSanitized.priceCents)}
                </p>
                <p className="text-xs text-slate-600">
                  Pagamento no Pix, Cartão ou na entrega
                </p>
              </div>
              <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                Opção: {detailSanitized.variation}
              </span>
            </div>

            {detailSanitized.description ? (
              <p className="text-sm leading-relaxed text-slate-600">
                {detailSanitized.description}
              </p>
            ) : null}

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <span className="text-sm font-medium text-[#0F172A]">Quantidade</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Diminuir quantidade"
                  disabled={detailQty <= 1}
                  onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                  className="inline-flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#0F172A] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <Minus className="size-4" />
                </button>
                <span className="min-w-[32px] text-center text-base font-bold text-[#0F172A]">
                  {detailQty}
                </span>
                <button
                  type="button"
                  aria-label="Aumentar quantidade"
                  onClick={() =>
                    setDetailQty((q) => Math.min(Math.max(1, detailSanitized.stock || 99), q + 1))
                  }
                  className="inline-flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <Plus className="size-4" />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </ModalContainer>

      {/* TELA 23: Carrinho & Finalizar no WhatsApp */}
      <DrawerContainer
        open={cartOpen}
        onOpenChange={(next) => {
          setCartOpen(next);
          if (!next) setCheckoutError422('');
        }}
        preventCloseWhileSubmitting={isSubmitting}
        size="default"
        className="max-[640px]:rounded-t-3xl"
        title="Sua Sacola de Compras"
        description={
          cart.length > 0
            ? `${totalItemsCount} ${totalItemsCount === 1 ? 'item selecionado' : 'itens selecionados'} · Total ${formatCurrencyBRL(grandTotalCents)}`
            : 'Adicione produtos da loja para finalizar no WhatsApp.'
        }
        footer={
          cart.length > 0 ? (
            <div className="space-y-2">
              {qualifiesForFreeShipping ? (
                <div
                  data-testid="cart-free-shipping-badge"
                  className="flex items-center justify-between rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700"
                >
                  <span>Entrega na sua região</span>
                  <span>✓ Frete Grátis</span>
                </div>
              ) : activeShippingCents > 0 ? (
                <div className="cg-tabular flex items-center justify-between text-xs text-slate-600">
                  <span>Taxa de entrega</span>
                  <span>{formatCurrencyBRL(activeShippingCents)}</span>
                </div>
              ) : null}
              {couponDiscountCents > 0 && appliedCoupon ? (
                <div
                  data-testid="cart-coupon-discount-row"
                  className="cg-tabular flex items-center justify-between rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-[#1D4ED8]"
                >
                  <span className="flex items-center gap-1.5">
                    Cupom {appliedCoupon.code} (-{appliedCoupon.discountPercent}%)
                    <button
                      type="button"
                      aria-label="Remover cupom"
                      onClick={() => setAppliedCoupon(null)}
                      className="rounded-full p-0.5 hover:bg-blue-100"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                  <span>-{formatCurrencyBRL(couponDiscountCents)}</span>
                </div>
              ) : null}
              {pixDiscountCents > 0 ? (
                <div
                  data-testid="cart-pix-discount-row"
                  className="cg-tabular flex items-center justify-between rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-extrabold text-emerald-700"
                >
                  <span>Desconto Pix (-{pixDiscountPercent}% Pix)</span>
                  <span>-{formatCurrencyBRL(pixDiscountCents)}</span>
                </div>
              ) : null}
              {checkoutError422 ? (
                <div
                  data-testid="cart-checkout-error-card"
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#991B1B]"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-bold text-[#7F1D1D]">
                        Não foi possível concluir o pedido
                      </p>
                      <p className="leading-snug">{checkoutError422}</p>
                      <button
                        type="button"
                        onClick={() => setCheckoutError422('')}
                        className="mt-1 inline-flex rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#991B1B] hover:bg-red-100"
                      >
                        Entendi / Revisar sacola
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-600">Total do Pedido</span>
                <strong
                  data-testid="cart-grand-total"
                  className="cg-tabular text-xl font-bold text-[#0F172A]"
                >
                  {formatCurrencyBRL(grandTotalCents)}
                </strong>
              </div>
              <ActionButton
                type="submit"
                form="storefront-checkout-form"
                variant="success"
                size={52}
                fullWidth
                className="min-h-[54px] py-2.5 leading-tight"
                isSubmitting={isSubmitting}
                loadingText="Enviando pedido..."
                disabled={!isCheckoutReady}
                rightIcon={<Send className="size-4" />}
              >
                Finalizar Pedido e Enviar no WhatsApp
              </ActionButton>
              {hasStorePhone ? (
                <a
                  data-testid="checkout-wa-direct-link"
                  href={buildWhatsappDirectUrl(storePhone, buildOrderWhatsappText())}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-[#15803D] transition-colors hover:bg-emerald-100"
                >
                  <MessageCircle className="size-4" />
                  Enviar direto para wa.me/{sanitizePhoneE164(storePhone)}
                </a>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {cart.length === 0 ? (
          <EmptyStateCard
            icon={<ShoppingBag className="size-7" />}
            title="Sua sacola está vazia"
            description="Escolha os produtos desejados na vitrine para fechar seu pedido direto no WhatsApp."
            ctaLabel="Escolher Produtos na Loja"
            onCta={() => setCartOpen(false)}
          />
        ) : (
          <div className="space-y-6">
            {/* Itens do Carrinho */}
            <div className="space-y-3">
              {cart.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3"
                >
                  <img
                    src={getImageSrc({
                      id: item.productId,
                      imageUrl: item.imageUrl,
                      name: item.name,
                      category: item.category,
                    })}
                    alt={item.name}
                    className="size-14 shrink-0 rounded-xl border border-slate-100 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug text-[#0F172A]">{item.name}</p>
                    <p className="text-xs text-slate-500">
                      {item.variation} · {formatCurrencyBRL(item.priceCents)}
                    </p>
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Diminuir quantidade de ${item.name}`}
                        disabled={item.quantity <= 1}
                        onClick={() => handleUpdateCartQty(item.productId, item.quantity - 1)}
                        className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0F172A] disabled:opacity-40"
                      >
                        <Minus className="size-3.5" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-bold">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Aumentar quantidade de ${item.name}`}
                        onClick={() => handleUpdateCartQty(item.productId, item.quantity + 1)}
                        className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0F172A]"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-sm font-bold text-[#0F172A]">
                      {formatCurrencyBRL(item.priceCents * item.quantity)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover ${item.name} da sacola`}
                      onClick={() => handleRemoveCartItem(item)}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-red-50 hover:text-[#EF4444]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Formulário de Finalização */}
            <form
              id="storefront-checkout-form"
              onSubmit={(e) => void handleSubmitOrder(e)}
              className="space-y-4 border-t border-slate-200 pt-4"
            >
              <div className="space-y-1.5">
                <label htmlFor="checkout-customer-name" className="block text-sm font-medium text-[#0F172A]">
                  Seu Nome <span className="text-xs font-normal text-slate-500">(opcional)</span>
                </label>
                <input
                  id="checkout-customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ex: Maria Clara (pode deixar vazio)"
                  className="min-h-[48px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="checkout-customer-phone" className="block text-sm font-medium text-[#0F172A]">
                  Seu WhatsApp com DDD <span className="text-xs font-normal text-slate-500">(opcional)</span>
                </label>
                <input
                  id="checkout-customer-phone"
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Ex: (11) 99988-7766 (pode deixar vazio)"
                  className="min-h-[48px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
                <p className="text-xs text-slate-500">
                  Você já pode enviar o pedido agora mesmo sem preencher endereço ou cadastro.
                </p>
              </div>

              <div className={`grid ${pickupAvailable ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                <button
                  type="button"
                  onClick={() => setDeliveryType('entrega')}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    deliveryType === 'entrega'
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Entrega
                </button>
                {pickupAvailable ? (
                  <button
                    type="button"
                    onClick={() => setDeliveryType('retirada')}
                    className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      deliveryType === 'retirada'
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Retirar na loja
                  </button>
                ) : null}
              </div>

              {/* Cupom de Desconto Colapsável */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                <button
                  type="button"
                  data-testid="cart-coupon-toggle"
                  onClick={() => setCouponExpanded((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-[#1D4ED8]"
                >
                  <span className="flex items-center gap-1.5">
                    <Tag className="size-3.5" aria-hidden="true" />
                    {appliedCoupon
                      ? `Cupom ${appliedCoupon.code} aplicado (-${appliedCoupon.discountPercent}%)`
                      : 'Possui cupom de desconto?'}
                  </span>
                  <span>{couponExpanded ? 'Fechar' : 'Aplicar'}</span>
                </button>
                {couponExpanded ? (
                  <div className="mt-2.5 space-y-1.5">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        data-testid="cart-coupon-input"
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(
                            e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20),
                          );
                          setCouponError('');
                        }}
                        placeholder="Ex: PRIMEIRA10"
                        className="h-[40px] flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs font-bold text-[#0F172A] uppercase focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                      <ActionButton
                        variant="primary"
                        size={44}
                        data-testid="cart-coupon-apply-btn"
                        onClick={handleApplyCoupon}
                      >
                        Aplicar
                      </ActionButton>
                    </div>
                    {couponError ? (
                      <p data-testid="cart-coupon-error" className="text-[11px] font-medium text-[#D94C4C]">
                        {couponError}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="checkout-delivery-notes" className="block text-xs font-medium text-slate-600">
                  {deliveryType === 'entrega' ? 'Endereço ou ponto de referência (opcional)' : 'Observação (opcional)'}
                </label>
                <input
                  id="checkout-delivery-notes"
                  type="text"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder={deliveryType === 'entrega' ? 'Rua, número, bairro...' : 'Ex: Retiro hoje às 16h'}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-600">Forma de Pagamento</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'pix' as const, label: 'Pix' },
                    { id: 'credit_card' as const, label: 'Cartão' },
                    { id: 'cash' as const, label: 'Dinheiro' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMethod(opt.id)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                        paymentMethod === opt.id
                          ? 'border-[#16A34A] bg-emerald-50 text-[#16A34A]'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {paymentMethod === opt.id ? <Check className="size-3.5" /> : null}
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </form>
          </div>
        )}
      </DrawerContainer>

      {canUseAiModify ? (
        <>
          <StorePagesExpansionModal
            open={expansionModalOpen}
            profile={profile}
            creditBalance={creditBalance}
            onClose={() => setExpansionModalOpen(false)}
            onPageCreated={(nextIr, createdSlug) => {
              if (nextIr && typeof nextIr === 'object') {
                setPatchedFormulaOverride(sanitizeFormulaV9Document(nextIr, profile) as FormulaV9Document);
              }
              if (createdSlug) setActivePageSlug(createdSlug);
            }}
            onNeedCredits={() => {
              setExpansionModalOpen(false);
              onBackToAdmin?.();
            }}
          />
        </>
      ) : null}
    </div>
  );
}
