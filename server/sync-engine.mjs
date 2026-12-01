import { createHash } from 'node:crypto';

export const PLACEHOLDER_PHONES = new Set([
  '5511999999999',
  '5500000000000',
  '5511000000000',
  '5511111111111',
  '0000000000000',
]);

export function sanitizePhoneE164(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12 && digits.length <= 13) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function isValidProductionPhone(raw) {
  const digits = sanitizePhoneE164(raw);
  if (digits.length < 12 || digits.length > 13) return false;
  if (PLACEHOLDER_PHONES.has(digits)) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  return true;
}

export function formatBRL(cents) {
  const safe = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(safe / 100);
}

function stableSortValue(value) {
  if (Array.isArray(value)) return value.map(stableSortValue);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stableSortValue(value[key]);
    return out;
  }
  return value;
}

export function computeDigest(value) {
  return createHash('sha256').update(JSON.stringify(stableSortValue(value))).digest('hex');
}

const ALLOWED_ITEM_TYPES = new Set([
  'produto_fisico',
  'servico_agendado',
  'kit_combo',
  'sob_medida',
]);

export function buildDefaultMensagemMoldeServer(product = {}, storeName = '') {
  const name = String(product.name || product.nome || 'Item').trim();
  const itemType = ALLOWED_ITEM_TYPES.has(product.itemType) ? product.itemType : 'produto_fisico';
  const variation = product.variation && product.variation !== 'Padrão' ? ` (${product.variation})` : '';
  const priceText = Number(product.priceCents || 0) > 0 ? formatBRL(product.priceCents) : 'sob consulta';
  const prazo = product.prazoOuDuracao ? ` | Prazo/Duração: ${product.prazoOuDuracao}` : '';
  const lojaSuffix = storeName ? ` na ${storeName}` : '';
  if (itemType === 'servico_agendado') {
    return `Olá${lojaSuffix}! Quero agendar o serviço *${name}*${variation} (${priceText}${prazo}). Quais horários disponíveis?`;
  }
  if (itemType === 'kit_combo') {
    return `Olá${lojaSuffix}! Tenho interesse no Kit *${name}*${variation} por ${priceText}. Pode me confirmar?`;
  }
  if (itemType === 'sob_medida') {
    return `Olá${lojaSuffix}! Quero orçamento sob medida para *${name}*${variation} (ref. ${priceText}${prazo}). Minhas especificações: `;
  }
  return `Olá${lojaSuffix}! Quero pedir *${name}*${variation} — valor ${priceText}${prazo}. Está disponível?`;
}

export function normalizeCatalogProduct(raw, index = 0) {
  const id = String(raw?.id || raw?.sku || `prod-${index + 1}`).trim();
  const sku = String(raw?.sku || id).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
  const priceCents = Number.isFinite(Number(raw?.priceCents))
    ? Math.max(0, Math.round(Number(raw.priceCents)))
    : Math.max(0, Math.round((Number(raw?.preco || raw?.price || 0)) * 100));
  const hasExplicitStock =
    (raw?.stock !== undefined && raw?.stock !== null) ||
    (raw?.estoque !== undefined && raw?.estoque !== null);
  const stock = hasExplicitStock
    ? Math.max(0, Math.round(Number(raw?.stock ?? raw?.estoque)))
    : raw?.stockStatus === 'in_stock'
      ? 10
      : 0;
  const lowStockThreshold = Number.isFinite(Number(raw?.lowStockThreshold))
    ? Math.max(0, Math.min(999, Math.round(Number(raw.lowStockThreshold))))
    : 3;
  const rawFocal = raw?.imageFocalPoint && typeof raw.imageFocalPoint === 'object' ? raw.imageFocalPoint : {};
  const focalX = Number.isFinite(Number(rawFocal.x)) ? Math.min(100, Math.max(0, Number(rawFocal.x))) : 50;
  const focalY = Number.isFinite(Number(rawFocal.y)) ? Math.min(100, Math.max(0, Number(rawFocal.y))) : 50;
  const imageUrl = String(raw?.imageUrl || raw?.fotoUrl || raw?.foto || '').trim();
  const name = String(raw?.name || raw?.nome || `Produto ${index + 1}`).trim();
  const variation = String(raw?.variation || raw?.variacao || 'Padrão').trim() || 'Padrão';
  const rawType = String(raw?.itemType || raw?.tipo || 'produto_fisico').trim();
  const itemType = ALLOWED_ITEM_TYPES.has(rawType) ? rawType : 'produto_fisico';
  const prazoOuDuracao = String(raw?.prazoOuDuracao || raw?.prazo || raw?.duracao || '').trim().slice(0, 120);
  const itensInclusosKit = Array.isArray(raw?.itensInclusosKit)
    ? raw.itensInclusosKit.map(x => String(x || '').trim()).filter(Boolean).slice(0, 30)
    : [];
  const rawMolde = String(raw?.mensagemMolde || '').trim().slice(0, 1000);
  const mensagemMolde = rawMolde || buildDefaultMensagemMoldeServer({
    name,
    variation,
    priceCents,
    itemType,
    prazoOuDuracao,
  });

  return {
    id,
    sku: sku || `SKU-${index + 1}`,
    name,
    category: String(raw?.category || raw?.categoria || 'Geral').trim() || 'Geral',
    description: String(raw?.description || raw?.descricao || '').trim(),
    priceCents,
    priceConfirmed: raw?.priceConfirmed !== false,
    variation,
    stock,
    trackStock: Boolean(raw?.trackStock),
    lowStockThreshold,
    autoPausedOutOfStock: Boolean(raw?.autoPausedOutOfStock),
    imageFocalPoint: { x: focalX, y: focalY },
    imageLowRes: Boolean(raw?.imageLowRes),
    active: raw?.active !== false && raw?.ativo !== false,
    imageUrl,
    approvedAsset: Boolean(raw?.approvedAsset ?? Boolean(imageUrl)),
    itemType,
    mensagemMolde,
    prazoOuDuracao,
    itensInclusosKit,
    updatedAt: String(raw?.updatedAt || new Date().toISOString()),
  };
}

export function normalizeProfile(raw = {}) {
  const safe = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const business = safe.business && typeof safe.business === 'object' ? safe.business : {};
  const whatsapp = safe.whatsapp && typeof safe.whatsapp === 'object' ? safe.whatsapp : {};
  const payment = safe.payment && typeof safe.payment === 'object' ? safe.payment : {};
  const delivery = safe.delivery && typeof safe.delivery === 'object' ? safe.delivery : {};
  const agent = safe.agent && typeof safe.agent === 'object' ? safe.agent : {};
  const brand = safe.brand && typeof safe.brand === 'object' ? safe.brand : {};
  const onboarding = safe.onboarding && typeof safe.onboarding === 'object' ? safe.onboarding : {};
  const catalog = safe.catalog && typeof safe.catalog === 'object' ? safe.catalog : {};
  const publishedStore = safe.publishedStore && typeof safe.publishedStore === 'object' ? safe.publishedStore : {};
  const storeLayoutRaw = safe.storeLayout && typeof safe.storeLayout === 'object' ? safe.storeLayout : {};

  const productsRaw = Array.isArray(catalog.products) ? catalog.products : [];
  const seenSkus = new Set();
  const products = [];
  for (let i = 0; i < productsRaw.length; i++) {
    const normalized = normalizeCatalogProduct(productsRaw[i], i);
    if (seenSkus.has(normalized.sku)) continue;
    seenSkus.add(normalized.sku);
    products.push(normalized);
  }

  const rawPhone = sanitizePhoneE164(whatsapp.phoneE164 || '');
  const methodsRaw = Array.isArray(payment.acceptedMethods) ? payment.acceptedMethods : ['pix', 'credit_card', 'debit_card', 'cash'];
  const allowedMethods = new Set(['pix', 'credit_card', 'debit_card', 'cash']);
  const acceptedMethods = methodsRaw.filter(m => allowedMethods.has(m));

  const toneAllowed = new Set(['proximo', 'formal', 'direto', 'consultivo']);
  const tone = toneAllowed.has(agent.tone) ? agent.tone : 'proximo';
  const businessModel = ['produtos', 'servicos', 'hibrido'].includes(business.businessModel)
    ? business.businessModel
    : 'produtos';
  const differentials = Array.isArray(business.differentials)
    ? business.differentials.map(d => String(d || '').trim().slice(0, 80)).filter(Boolean).slice(0, 6)
    : [];
  const fontStyle = ['modern_sans', 'editorial_serif', 'clean_geometric'].includes(brand.fontStyle)
    ? brand.fontStyle
    : 'modern_sans';
  const visualMood = ['boutique', 'direct', 'warm'].includes(brand.visualMood)
    ? brand.visualMood
    : 'boutique';
  const preferredTrack = ['store_first', 'whatsapp_first', 'full_guided'].includes(onboarding.preferredTrack)
    ? onboarding.preferredTrack
    : 'full_guided';
  const deliveryAllowed = new Set(['pickup', 'local', 'national']);
  const deliveryModesRaw = Array.isArray(business.deliveryModes)
    ? business.deliveryModes.filter(m => deliveryAllowed.has(m))
    : ['pickup', 'local'];
  const paymentPolicy = ['on_delivery', 'pix_discount', 'deposit_50'].includes(payment.paymentPolicy)
    ? payment.paymentPolicy
    : 'pix_discount';

  const rawShipping = safe.shipping && typeof safe.shipping === 'object' ? safe.shipping : null;
  const deliveryFeeBase = Math.max(0, Math.round(Number(delivery.defaultFeeCents) || 0));
  const shippingConfig = {
    fixedFeeCents: rawShipping && rawShipping.fixedFeeCents !== undefined
      ? Math.max(0, Math.round(Number(rawShipping.fixedFeeCents) || 0))
      : deliveryFeeBase,
    freeShippingThresholdCents: rawShipping && rawShipping.freeShippingThresholdCents !== undefined
      ? Math.max(0, Math.round(Number(rawShipping.freeShippingThresholdCents) || 0))
      : 0,
    pickupAvailable: rawShipping && rawShipping.pickupAvailable !== undefined
      ? Boolean(rawShipping.pickupAvailable)
      : delivery.pickupEnabled !== false,
  };
  const syncedPickupEnabled = rawShipping && rawShipping.pickupAvailable !== undefined
    ? shippingConfig.pickupAvailable
    : delivery.pickupEnabled !== false;
  const syncedDeliveryFee = rawShipping && rawShipping.fixedFeeCents !== undefined
    ? shippingConfig.fixedFeeCents
    : deliveryFeeBase;

  const couponsRaw = Array.isArray(safe.coupons) ? safe.coupons : [];
  const seenCouponCodes = new Set();
  const coupons = [];
  for (const item of couponsRaw) {
    if (!item || typeof item !== 'object') continue;
    const code = String(item.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 20);
    if (code.length < 3 || seenCouponCodes.has(code)) continue;
    seenCouponCodes.add(code);
    const pct = Math.min(90, Math.max(1, Math.round(Number(item.discountPercent) || 0)));
    coupons.push({
      code,
      discountPercent: pct,
      active: item.active !== false,
      expiresAt: item.expiresAt ? String(item.expiresAt).slice(0, 40) : null,
      usageCount: Math.max(0, Math.round(Number(item.usageCount) || 0)),
    });
    if (coupons.length >= 25) break;
  }

  return {
    schemaVersion: 1,
    onboarding: {
      whatsappConnected: Boolean(onboarding.whatsappConnected),
      whatsappConfirmed: Boolean(onboarding.whatsappConfirmed),
      fichaCompleted: Boolean(onboarding.fichaCompleted),
      storeGenerated: Boolean(onboarding.storeGenerated),
      preferredTrack,
      completedFirstSimulatedOrder: Boolean(onboarding.completedFirstSimulatedOrder),
    },
    business: {
      name: String(business.name || '').trim().slice(0, 120),
      segment: String(business.segment || 'Geral').trim().slice(0, 80) || 'Geral',
      businessModel,
      description: String(business.description || '').trim().slice(0, 500),
      experienceGoal: String(business.experienceGoal || '').trim().slice(0, 260),
      differentials,
      campaignTheme: String(business.campaignTheme || '').trim().slice(0, 120),
      address: String(business.address || '').trim().slice(0, 240),
      mapsUrl: String(business.mapsUrl || '').trim().slice(0, 300),
      hours: String(business.hours ?? 'Seg a Sáb · 09h às 19h').trim().slice(0, 140),
      email: String(business.email || '').trim().slice(0, 140),
      deliveryModes: deliveryModesRaw,
    },
    whatsapp: {
      connected: Boolean(whatsapp.connected),
      jid: String(whatsapp.jid || '').trim().slice(0, 120),
      phoneE164: rawPhone,
      displayPhone: String(whatsapp.displayPhone || rawPhone).trim().slice(0, 40),
      profileName: String(whatsapp.profileName || '').trim().slice(0, 120),
      profilePhotoUrl: String(whatsapp.profilePhotoUrl || '').trim().slice(0, 500),
      verifiedOrigin: whatsapp.verifiedOrigin === 'manual' ? 'manual' : 'baileys',
    },
    payment: {
      pixKey: String(payment.pixKey || '').trim().slice(0, 160),
      pixDiscountPercent: Math.min(90, Math.max(0, Number(payment.pixDiscountPercent) || 0)),
      acceptedMethods,
      paymentPolicy,
    },
    delivery: {
      pickupEnabled: syncedPickupEnabled,
      deliveryEnabled: delivery.deliveryEnabled !== false,
      areas: Array.isArray(delivery.areas)
        ? delivery.areas.map(a => String(a).trim()).filter(Boolean).slice(0, 40)
        : [],
      defaultFeeCents: syncedDeliveryFee,
      pickupHours: String(delivery.pickupHours || 'Seg a Sáb · 09h às 18h').trim().slice(0, 140),
    },
    shipping: shippingConfig,
    coupons,
    agent: {
      name: String(agent.name || 'Sofia').trim().slice(0, 80) || 'Sofia',
      tone,
      autoReplyEnabled: agent.autoReplyEnabled !== false,
      welcomeMessage: String(agent.welcomeMessage || '').trim().slice(0, 400),
    },
    brand: {
      instagram: String(brand.instagram || '').trim().slice(0, 80),
      logoUrl: String(brand.logoUrl || '').trim().slice(0, 600000),
      storefrontPhotoUrl: String(brand.storefrontPhotoUrl || '').trim().slice(0, 600000),
      heroImageUrl: String(brand.heroImageUrl || '').trim().slice(0, 600000),
      heroBackgroundUrl: String(brand.heroBackgroundUrl || '').trim().slice(0, 600000),
      pageBackgroundUrl: String(brand.pageBackgroundUrl || '').trim().slice(0, 600000),
      sectionBackgrounds:
        brand.sectionBackgrounds && typeof brand.sectionBackgrounds === 'object'
          ? Object.fromEntries(
              Object.entries(brand.sectionBackgrounds)
                .filter(([k, v]) => typeof k === 'string' && k.length <= 48 && typeof v === 'string' && v.trim())
                .slice(0, 24)
                .map(([k, v]) => [k, String(v).trim().slice(0, 600000)]),
            )
          : {},
      primaryColor: /^#[0-9a-f]{3,8}$/i.test(String(brand.primaryColor || '')) ? String(brand.primaryColor) : '#111827',
      accentColor: /^#[0-9a-f]{3,8}$/i.test(String(brand.accentColor || '')) ? String(brand.accentColor) : '#10b981',
      fontStyle,
      visualMood,
      generateAiLogo: Boolean(brand.generateAiLogo),
      themePreset: String(brand.themePreset || 'minimal-luxury').trim().slice(0, 60) || 'minimal-luxury',
    },
    catalog: {
      products,
    },
    publishedStore: {
      published: Boolean(publishedStore.published),
      publishedAt: publishedStore.publishedAt ? String(publishedStore.publishedAt) : null,
      publicSlug: String(publishedStore.publicSlug || '').trim().slice(0, 100),
      sourceRevision: Math.max(0, Math.round(Number(publishedStore.sourceRevision) || 0)),
      snapshotRequired: publishedStore.snapshotRequired === true,
    },
    storeLayout: {
      storePrompt: String(storeLayoutRaw.storePrompt || '').trim().slice(0, 4000),
      presetBase: String(storeLayoutRaw.presetBase || 'HYBRID_EDITORIAL_COMMERCE').trim().slice(0, 80),
      widgets: Array.isArray(storeLayoutRaw.widgets) ? storeLayoutRaw.widgets.slice(0, 60) : [],
      ...(storeLayoutRaw.executionPlan && typeof storeLayoutRaw.executionPlan === 'object'
        ? { executionPlan: storeLayoutRaw.executionPlan }
        : {}),
      ...(storeLayoutRaw.formulasIr && typeof storeLayoutRaw.formulasIr === 'object'
        ? { formulasIr: storeLayoutRaw.formulasIr }
        : {}),
      reviews: Array.isArray(storeLayoutRaw.reviews) ? storeLayoutRaw.reviews.slice(0, 50) : [],
      faq: Array.isArray(storeLayoutRaw.faq) ? storeLayoutRaw.faq.slice(0, 50) : [],
      updatedAt: String(storeLayoutRaw.updatedAt || '').trim(),
    },
    ...(safe.desktopPrefs && typeof safe.desktopPrefs === 'object'
      ? {
          desktopPrefs: {
            minimizeToTray: safe.desktopPrefs.minimizeToTray !== false,
            soundNewOrder: safe.desktopPrefs.soundNewOrder !== false,
            soundHumanAlert: safe.desktopPrefs.soundHumanAlert !== false,
            lowCreditEmailAlert: safe.desktopPrefs.lowCreditEmailAlert !== false,
            offlineEmailAlert: safe.desktopPrefs.offlineEmailAlert !== false,
          },
        }
      : {}),
  };
}

export function diffProfile(prevRaw, nextRaw) {
  const prev = normalizeProfile(prevRaw);
  const next = normalizeProfile(nextRaw);
  const changedPaths = [];
  const targets = new Set();

  function walk(prefix, a, b) {
    if (a === b) return;
    if (Array.isArray(a) || Array.isArray(b) || typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
      if (JSON.stringify(a) !== JSON.stringify(b)) changedPaths.push(prefix);
      return;
    }
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      walk(nextPrefix, a[key], b[key]);
    }
  }

  walk('', prev, next);

  for (const changed of changedPaths) {
    if (changed.startsWith('business.') || changed.startsWith('whatsapp.') || changed.startsWith('catalog.')) {
      targets.add('store');
      targets.add('bot');
      targets.add('dashboard');
    } else if (changed === 'payment.pixKey') {
      targets.add('bot');
    } else if (changed.startsWith('payment.') || changed.startsWith('delivery.') || changed.startsWith('shipping.') || changed.startsWith('coupons')) {
      targets.add('store');
      targets.add('bot');
    } else if (changed.startsWith('agent.')) {
      targets.add('bot');
    } else if (changed.startsWith('brand.')) {
      targets.add('store');
      targets.add('dashboard');
    } else if (changed.startsWith('onboarding.') || changed.startsWith('publishedStore.') || changed.startsWith('storeLayout.')) {
      targets.add('store');
      targets.add('dashboard');
    }
  }

  return { changedPaths, targets: [...targets] };
}

export function buildBotProjections(profileRaw, sourceRevision = 0) {
  const profile = normalizeProfile(profileRaw);

  const toneInstruction = {
    proximo: 'Use tom próximo, educado, claro e acolhedor.',
    formal: 'Use tom formal, objetivo e respeitoso.',
    direto: 'Use respostas curtas, práticas e diretas ao ponto.',
    consultivo: 'Ajude o cliente a comparar opções e escolher a melhor variação.',
  }[profile.agent.tone];

  const promptGuardrail = [
    `Você é ${profile.agent.name}, assistente oficial da loja ${profile.business.name || 'Loja'} (revisão ${sourceRevision}).`,
    toneInstruction,
    profile.business.hours ? `Horário de funcionamento: ${profile.business.hours}.` : '',
    profile.business.address ? `Endereço da loja: ${profile.business.address}.` : '',
    `Formas de pagamento aceitas: ${profile.payment.acceptedMethods.join(', ')}.`,
    profile.payment.pixDiscountPercent > 0 ? `Desconto à vista no Pix: ${profile.payment.pixDiscountPercent}%.` : '',
    'Nunca invente preços ou estoque fora do catálogo oficial (skus.json).',
    'Ao detectar 🛒 NOVO PEDIDO, confirme os itens recalculados pelo catálogo oficial e peça endereço completo + forma de pagamento antes de informar a chave Pix. Nunca envie asteriscos ou códigos SKU ao cliente.',
  ].filter(Boolean).join('\n');

  const configLoja = {
    schemaVersion: 1,
    sourceRevision,
    onboardingConcluido: Boolean(profile.onboarding.whatsappConfirmed || profile.onboarding.fichaCompleted),
    nome: profile.business.name || 'Loja CompanyGen',
    nomeLoja: profile.business.name || 'Loja CompanyGen',
    segmento: profile.business.segment,
    descricao: profile.business.description,
    endereco: profile.business.address,
    mapsUrl: profile.business.mapsUrl,
    horario: profile.business.hours,
    email: profile.business.email,
    telefoneWhatsapp: profile.whatsapp.phoneE164,
    chavePix: profile.payment.pixKey,
    descontoPix: profile.payment.pixDiscountPercent,
    formasPagamento: profile.payment.acceptedMethods,
    retiradaAtiva: profile.delivery.pickupEnabled,
    entregaAtiva: profile.delivery.deliveryEnabled,
    regioesEntrega: profile.delivery.areas,
    fretePadraoCentavos: profile.delivery.defaultFeeCents,
    freteGratisAcimaCentavos: profile.shipping?.freeShippingThresholdCents || 0,
    cuponsAtivos: (profile.coupons || []).filter((c) => c.active !== false).map((c) => ({
      code: c.code,
      discountPercent: c.discountPercent,
    })),
    horarioRetirada: profile.delivery.pickupHours,
    instagram: profile.brand.instagram,
    logoUrl: profile.brand.logoUrl,
    atendenteNome: profile.agent.name,
    atendenteTom: profile.agent.tone,
    saudacaoInicial: profile.agent.welcomeMessage,
  };

  const configuracoesPatch = {
    sourceRevision,
    nomeEmpresa: profile.business.name || 'Loja CompanyGen',
    nomeAtendente: profile.agent.name,
    tomVoz: profile.agent.tone,
    iaAtiva: profile.agent.autoReplyEnabled,
    botAtivo: profile.agent.autoReplyEnabled,
    somenteNovas: true,
    promptPersonalizado: promptGuardrail,
    telefoneConectado: profile.whatsapp.phoneE164,
  };

  const skus = profile.catalog.products.map(product => ({
    id: product.id,
    sku: product.sku,
    nome: product.name,
    categoria: product.category,
    descricao: product.description,
    preco: Number((product.priceCents / 100).toFixed(2)),
    priceCents: product.priceCents,
    variacao: product.variation,
    estoque: product.stock,
    ativo: product.active,
    imagem: product.imageUrl,
    fotoUrl: product.imageUrl,
    approvedAsset: product.approvedAsset,
    itemType: product.itemType,
    mensagemMolde: product.mensagemMolde,
    prazoOuDuracao: product.prazoOuDuracao,
    itensInclusosKit: product.itensInclusosKit,
    sourceRevision,
  }));

  return {
    sourceRevision,
    digest: computeDigest({ configLoja, configuracoesPatch, skus }),
    configLoja,
    configuracoesPatch,
    skus,
  };
}

export function buildPublicStoreProjection(profileRaw, sourceRevision = 0) {
  const profile = normalizeProfile(profileRaw);
  // Positive allowlist ONLY: never emits payment.pixKey, agent internal prompts, or operator credentials.
  return {
    schemaVersion: 1,
    sourceRevision,
    business: {
      name: profile.business.name || 'Minha Loja',
      segment: profile.business.segment,
      businessModel: profile.business.businessModel,
      description: profile.business.description,
      address: profile.business.address,
      mapsUrl: profile.business.mapsUrl,
      hours: profile.business.hours,
    },
    whatsapp: {
      connected: profile.whatsapp.connected,
      phoneE164: profile.whatsapp.phoneE164,
      displayPhone: profile.whatsapp.displayPhone,
      phoneValid: isValidProductionPhone(profile.whatsapp.phoneE164),
    },
    paymentPublic: {
      pixDiscountPercent: profile.payment.pixDiscountPercent,
      acceptedMethods: profile.payment.acceptedMethods,
    },
    delivery: {
      pickupEnabled: profile.delivery.pickupEnabled,
      deliveryEnabled: profile.delivery.deliveryEnabled,
      areas: profile.delivery.areas,
      defaultFeeCents: profile.delivery.defaultFeeCents,
      pickupHours: profile.delivery.pickupHours,
    },
    shipping: profile.shipping,
    coupons: (profile.coupons || []).filter((c) => c.active !== false).map((c) => ({
      code: c.code,
      discountPercent: c.discountPercent,
      active: true,
      expiresAt: c.expiresAt || null,
    })),
    brand: {
      instagram: profile.brand.instagram,
      logoUrl: profile.brand.logoUrl,
      storefrontPhotoUrl: profile.brand.storefrontPhotoUrl,
      primaryColor: profile.brand.primaryColor,
      accentColor: profile.brand.accentColor,
      fontStyle: profile.brand.fontStyle,
      themePreset: profile.brand.themePreset,
    },
    products: profile.catalog.products
      .filter(p => p.active)
      .map(p => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        description: p.description,
        priceCents: p.priceCents,
        variation: p.variation,
        stock: p.stock,
        lowStockThreshold: p.lowStockThreshold,
        imageFocalPoint: p.imageFocalPoint,
        imageUrl: p.imageUrl,
        approvedAsset: p.approvedAsset,
        itemType: p.itemType,
        mensagemMolde: p.mensagemMolde,
        prazoOuDuracao: p.prazoOuDuracao,
        itensInclusosKit: p.itensInclusosKit,
      })),
    storeLayout: profile.storeLayout,
  };
}

export function recalculateOrderTotals(rawItems = [], skus = [], shippingCents = 0) {
  const normalizedSkus = Array.isArray(skus) ? skus : [];
  const bySku = new Map();
  const byName = new Map();
  for (const item of normalizedSkus) {
    const skuKey = String(item?.sku || '').trim().toUpperCase();
    const nameKey = String(item?.name || item?.nome || '').trim().toLowerCase();
    const priceCents = Number.isFinite(Number(item?.priceCents))
      ? Math.max(0, Math.round(Number(item.priceCents)))
      : Math.max(0, Math.round(Number(item?.preco || 0) * 100));
    const entry = {
      sku: skuKey || String(item?.id || ''),
      name: String(item?.name || item?.nome || '').trim(),
      variation: String(item?.variation || item?.variacao || 'Padrão').trim(),
      unitPriceCents: priceCents,
      active: item?.active !== false && item?.ativo !== false,
    };
    if (skuKey) bySku.set(skuKey, entry);
    if (nameKey) byName.set(nameKey, entry);
  }

  const verifiedItems = [];
  const unmatchedItems = [];
  let subtotalCents = 0;

  for (const raw of Array.isArray(rawItems) ? rawItems : []) {
    const quantity = Math.max(1, Math.min(999, Math.round(Number(raw?.quantity || raw?.qty || 1))));
    const skuLookup = String(raw?.sku || '').trim().toUpperCase();
    const nameLookup = String(raw?.name || raw?.nome || '').trim().toLowerCase();
    let matched = (skuLookup && bySku.get(skuLookup)) || (nameLookup && byName.get(nameLookup));
    if (!matched && nameLookup) {
      for (const [candidateName, entry] of byName.entries()) {
        if (nameLookup.includes(candidateName) || candidateName.includes(nameLookup)) {
          matched = entry;
          break;
        }
      }
    }
    if (!matched || !matched.active) {
      unmatchedItems.push(String(raw?.name || raw?.sku || 'item desconhecido'));
      continue;
    }
    const lineTotalCents = matched.unitPriceCents * quantity;
    subtotalCents += lineTotalCents;
    verifiedItems.push({
      sku: matched.sku,
      name: matched.name,
      variation: matched.variation,
      quantity,
      unitPriceCents: matched.unitPriceCents,
      lineTotalCents,
    });
  }

  const safeShipping = Math.max(0, Math.round(Number(shippingCents) || 0));
  return {
    verifiedItems,
    unmatchedItems,
    subtotalCents,
    shippingCents: safeShipping,
    totalCents: subtotalCents + safeShipping,
  };
}

function resolveOrderSalesChannel(order) {
  const ch = String(order?.source_channel || order?.channel || '').toLowerCase();
  if (order?.manual === true || String(order?.order_ref || '').startsWith('PED-') || ch.includes('counter') || ch.includes('manual') || ch.includes('balcao')) {
    return 'counter';
  }
  if (ch.includes('whatsapp') || ch.includes('sofia')) {
    return 'whatsapp';
  }
  return 'storefront';
}

export function buildDashboardProjection(profileRaw, sourceRevision, orders = [], metrics = {}, whatsappData = {}, options = {}) {
  const profile = normalizeProfile(profileRaw);
  const safeOrders = Array.isArray(orders) ? orders : [];
  const rawPeriod = String(options?.period || '').trim().toLowerCase();
  const rawDays = rawPeriod === '7d' ? 7 : rawPeriod === '30d' ? 30 : rawPeriod === 'all' ? 'all' : options?.days;
  const isAll = rawDays === 'all' || rawDays === 'todos' || rawDays === null;
  const parsedDays = Number(rawDays);
  const periodDays = isAll ? 'all' : (Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 7);

  let filteredOrders = safeOrders;
  if (periodDays !== 'all') {
    const cutoffMs = Date.now() - periodDays * 24 * 60 * 60 * 1000;
    filteredOrders = safeOrders.filter(order => {
      if (!order?.created_at) return true;
      const ts = new Date(order.created_at).getTime();
      return !Number.isFinite(ts) || ts >= cutoffMs;
    });
  }

  const conversas = Array.isArray(whatsappData?.conversas) ? whatsappData.conversas : [];

  let messagesCount = 0;
  for (const conv of conversas) {
    if (Array.isArray(conv?.mensagens)) messagesCount += conv.mensagens.length;
    else if (Number.isFinite(Number(conv?.totalMensagens))) messagesCount += Number(conv.totalMensagens);
  }

  const activeProducts = profile.catalog.products.filter(p => p.active);
  const stockUnits = activeProducts.reduce((sum, p) => sum + (Number(p.stock) || 0), 0);

  // BUG-F06-03: Exclui cancelados e simulações de todos os cálculos financeiros reais e CRM
  const validFinancialOrders = filteredOrders.filter(
    order => order && order.status !== 'cancelado' && order.status !== 'cancelled' && !order.isSimulation && !order.is_simulation,
  );
  const salesCents = validFinancialOrders.reduce((sum, order) => sum + (Number(order?.total_cents) || 0), 0);
  const validOrderCount = validFinancialOrders.length;
  const avgTicketCents = validOrderCount > 0 ? Math.round(salesCents / validOrderCount) : 0;

  const byChannel = { storefront: 0, whatsapp: 0, counter: 0 };
  const productAgg = new Map();
  const customerAgg = new Map();

  for (const order of validFinancialOrders) {
    const channel = resolveOrderSalesChannel(order);
    byChannel[channel] += 1;

    for (const item of Array.isArray(order.items) ? order.items : []) {
      const name = String(item?.name || item?.sku || 'Produto').trim();
      const sku = String(item?.sku || name).trim().toUpperCase();
      const qty = Math.max(1, Math.round(Number(item?.quantity || item?.qty || 1)));
      const lineCents = Math.max(0, Math.round(Number(item?.lineTotalCents || (Number(item?.unitPriceCents || 0) * qty))));
      const prev = productAgg.get(sku) || {
        sku,
        name,
        storefrontQty: 0,
        whatsappQty: 0,
        counterQty: 0,
        totalQty: 0,
        revenueCents: 0,
      };
      if (channel === 'storefront') prev.storefrontQty += qty;
      else if (channel === 'whatsapp') prev.whatsappQty += qty;
      else prev.counterQty += qty;
      prev.totalQty += qty;
      prev.revenueCents += lineCents;
      productAgg.set(sku, prev);
    }

    const phoneDigits = String(order.customer_jid || '').replace(/@.*/, '').replace(/\D/g, '');
    const customerName = String(order.customer_name || 'Cliente').trim() || 'Cliente';
    const customerKey = phoneDigits || customerName.toLowerCase();
    const curCust = customerAgg.get(customerKey) || {
      customerKey,
      customerName,
      phone: phoneDigits,
      orderCount: 0,
      totalCents: 0,
      lastOrderAt: order.created_at || new Date().toISOString(),
    };
    curCust.orderCount += 1;
    curCust.totalCents += Math.max(0, Number(order.total_cents) || 0);
    if (order.created_at && new Date(order.created_at).getTime() > new Date(curCust.lastOrderAt).getTime()) {
      curCust.lastOrderAt = order.created_at;
    }
    if (!curCust.phone && phoneDigits) curCust.phone = phoneDigits;
    customerAgg.set(customerKey, curCust);
  }

  const topProducts = Array.from(productAgg.values())
    .sort((a, b) => b.totalQty - a.totalQty || b.revenueCents - a.revenueCents)
    .slice(0, 5);
  const repeatCustomers = Array.from(customerAgg.values())
    .sort((a, b) => b.orderCount - a.orderCount || b.totalCents - a.totalCents)
    .slice(0, 20);

  return {
    sourceRevision,
    periodDays,
    businessName: profile.business.name || 'Minha Loja',
    whatsappConnected: profile.whatsapp.connected || Boolean(whatsappData?.conectado),
    displayPhone: profile.whatsapp.displayPhone || profile.whatsapp.phoneE164 || '',
    visitsTotal: Number(metrics?.visits_total || 0),
    visitsByDay: metrics?.visits_by_day && typeof metrics.visits_by_day === 'object' ? metrics.visits_by_day : {},
    ordersCount: validOrderCount,
    salesCents,
    messagesCount,
    catalogCount: activeProducts.length,
    stockUnits,
    recentOrders: filteredOrders.slice(0, 50),
    crmSummary: {
      totalRevenueCents: salesCents,
      orderCount: validOrderCount,
      avgTicketCents,
      byChannel,
      topProducts,
      repeatCustomers,
    },
  };
}
