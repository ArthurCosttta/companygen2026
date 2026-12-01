import { normalizeForMatch } from './normalize-for-match.mjs';
import { extractItemsFromWhatsappText } from './extract-items-from-whatsapp-text.mjs';
import { findBestCatalogProduct } from './find-best-catalog-product.mjs';
import { detectSourceComponent } from './detect-source-component.mjs';
import { catalogItemFacts } from './catalog-item-facts.mjs';

export function classifyWhatsappMessage({
  messageText,
  products = [],
  brainConfig = null,
  profile = null,
  source = 'whatsapp_direct',
  audioFailed = false,
}) {
  const raw = String(messageText || '').trim();
  const rawWithoutSystemTags = raw
    .replace(/\[Áudio do cliente[^\]]*\]/gi, ' ')
    .replace(/\[Cliente enviou uma (?:foto|imagem[^\]]*)\]/gi, ' ')
    .trim();
  const effectiveRaw = rawWithoutSystemTags || raw;
  const norm = normalizeForMatch(effectiveRaw);
  const normForEscalation = normalizeForMatch(rawWithoutSystemTags);

  if (audioFailed && !rawWithoutSystemTags) {
    return {
      intent: 'GENERAL_QUESTION',
      orderRef: undefined,
      itemsDetected: [],
      totalCents: 0,
      confidence: 0.9,
      requiresHuman: false,
      escalationReason: '',
      suggestedReply: '',
      source,
      sourceComponent: 'WhatsApp Direto',
      matchedKeywords: [],
      isD1Purchase: false,
    };
  }

  const isVitrineCheckout =
    source === 'vitrine_checkout' ||
    /\bnov[oa]\s+(?:pedido|compra)\b/.test(norm) ||
    (raw.includes('🛒') &&
      (/\b(?:itens|total|carrinho|pedido|subtotal)\b/.test(norm) ||
        /\d+\s*[x×]/.test(norm))) ||
    /\bref:\s*cg-[a-z0-9]{3,}/i.test(raw);

  const refMatch = raw.match(/\bRef:\s*(CG-[A-Z0-9-]{3,12})/i);
  const orderRef = refMatch ? refMatch[1].toUpperCase() : undefined;

  const itemsDetected = extractItemsFromWhatsappText(raw, products);
  const totalCents = itemsDetected.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const hasNonPurchasableItem = itemsDetected.some((item) => {
    const product = products.find((candidate) => candidate?.id === item.productId || candidate?.sku === item.sku);
    const facts = catalogItemFacts(product, profile);
    return facts.isService || !facts.hasConfirmedPrice;
  });

  const escalateOnDiscount = brainConfig?.escalateOnDiscount !== false;
  const escalateOnComplaint = brainConfig?.escalateOnComplaintOrRefund !== false;
  const escalateOnHighTicket = brainConfig?.escalateOnHighTicketCustom !== false;
  const escalateOnDoubt = brainConfig?.escalateOnOutOfCatalogDoubt !== false;

  const matchedKeywords = [];
  let escalationReason = '';

  const explicitHumanRegex =
    /\b(?:falar com (?:um |uma )?(?:atendente|humano|vendedor|gerente|pessoa|alguem)|atendimento humano|preciso de (?:um )?(?:atendente|humano)|quero (?:um )?(?:humano|atendente)|chamar? (?:um )?(?:atendente|humano)|transfer(?:ir|e) (?:para )?(?:um )?(?:atendente|humano)|falar com gente)\b/;
  const discountRegex =
    /\b(?:desconto|negociar|negociacao|abaixar|mais barato|preco menor|condicao especial|valor menor|cupom|atacado|revenda)\b/;
  const complaintRefundRegex =
    /\b(?:reclamacao|reclamar|procon|defeito|estragou|quebrou|rasgou|veio errado|nao chegou|atrasado|reembolso|estorno|devolucao|cancelar pedido|garantia|insatisfeito|pessimo|horrivel)\b/;
  const highTicketRegex =
    /\b(?:orcamento personalizado|sob medida|projeto especial|pedido grande|encomenda especial|corporativo)\b/;
  const unresolvedDoubtRegex =
    /\b(?:nao entendi|duvida fora do catalogo|ninguem responde|nao resolveu|caso especifico|problema complexo)\b/;

  const normWithoutAutoFooter = isVitrineCheckout
    ? normForEscalation.replace(/desconto\s+(?:no\s+|a\s+vista\s+)?pix/g, '')
    : normForEscalation;

  const hasActiveStoreCoupons = Array.isArray(profile?.coupons) && profile.coupons.some((c) => c && c.active !== false);
  const asksCouponOnly =
    hasActiveStoreCoupons &&
    /\bcupom|cupons\b/.test(normForEscalation) &&
    !/\b(?:atacado|revenda|reembolso|reclamacao|gerente|humano)\b/.test(normForEscalation);
  const asksPixOrCashDiscountOnly =
    /\b(?:desconto|a vista|pix)\b/.test(normForEscalation) &&
    /\bpix\b/.test(normForEscalation) &&
    !/\b(?:abaixar|negociar|negociacao|menor|mais barato|atacado|revenda|gerente|humano)\b/.test(normForEscalation);

  if (explicitHumanRegex.test(normForEscalation)) {
    matchedKeywords.push('atendimento humano');
    escalationReason = 'Cliente solicitou atendimento humano direto';
  } else if (escalateOnComplaint && complaintRefundRegex.test(normForEscalation)) {
    matchedKeywords.push('reclamação/reembolso');
    escalationReason = 'Reclamação, defeito ou solicitação de reembolso/troca';
  } else if (escalateOnDiscount && discountRegex.test(products.reduce((text, product) => {
    const name = normalizeForMatch(product?.name || '');
    return name.includes('negociacao') ? text.replace(name, ' ') : text;
  }, normWithoutAutoFooter)) && !asksCouponOnly && !asksPixOrCashDiscountOnly && !isVitrineCheckout) {
    matchedKeywords.push('negociação/desconto');
    escalationReason = 'Cliente solicitou desconto ou negociação comercial';
  } else if (escalateOnHighTicket && highTicketRegex.test(normForEscalation)) {
    matchedKeywords.push('orçamento high-ticket');
    escalationReason = 'Solicitação de orçamento personalizado ou pedido especial';
  } else if (escalateOnDoubt && unresolvedDoubtRegex.test(normForEscalation)) {
    matchedKeywords.push('dúvida não resolvida');
    escalationReason = 'Dúvida técnica ou situação fora do catálogo padrão';
  } else if (normForEscalation && Array.isArray(brainConfig?.escalationKeywords)) {
    for (const kw of brainConfig.escalationKeywords) {
      const cleanKw = normalizeForMatch(kw);
      if (!cleanKw || cleanKw.length < 3) continue;
      if (isVitrineCheckout && cleanKw === 'desconto') continue;
      if (normForEscalation.includes(cleanKw)) {
        matchedKeywords.push(String(kw).trim());
        escalationReason = `Gatilho configurado detectado: "${String(kw).trim()}"`;
        break;
      }
    }
  }

  if (escalationReason) {
    return {
      intent: 'HUMAN_ESCALATION',
      orderRef,
      itemsDetected,
      totalCents,
      confidence: 0.96,
      requiresHuman: true,
      escalationReason,
      suggestedReply: '',
      source: isVitrineCheckout ? 'vitrine_checkout' : source,
      sourceComponent: detectSourceComponent(raw, isVitrineCheckout),
      matchedKeywords,
      isD1Purchase: false,
    };
  }

  const isQuestionPhrase =
    /\b(?:qual (?:e |é )?o preco|quanto custa|quanto e|quanto sai|quanto fica|qual valor|tem tamanho|voce tem|voces tem|como funciona|qual o prazo|aceita pix|aceitam pix|onde fica|endereco)\b/.test(
      norm,
    ) ||
    (raw.includes('?') &&
      !/\b(?:manda o pix|fechar pedido|finalizar|quero comprar|vou levar)\b/.test(norm));

  const explicitPurchaseVerb =
    /\b(?:quero comprar|vou comprar|vou levar|quero levar|quero pedir|fechar pedido|fechar a compra|finalizar pedido|finalizar compra|fazer pedido|fazer um pedido|pode separar|quero encomendar|confirmar compra|confirmar pedido|quero reservar|quero agendar)\b/.test(
      norm,
    );
  const explicitQtyMatch =
    /\b\d+\s*(?:[x×]|unidades?|un\b|kits?|pe[çc]as?)\b/.test(norm);
  const serviceItem = itemsDetected.find((item) => {
    const product = products.find((candidate) => candidate?.id === item.productId || candidate?.sku === item.sku);
    return catalogItemFacts(product, profile).isService;
  });
  if (serviceItem && /\b(?:agendar|agendamento|marcar|reservar horario|quero uma consulta)\b/.test(norm)) {
    return {
      intent: 'SERVICE_BOOKING',
      itemsDetected,
      totalCents: 0,
      confidence: 0.94,
      requiresHuman: false,
      suggestedReply: '',
      source,
      sourceComponent: 'Painel de Agendamento',
      matchedKeywords: [serviceItem.name],
      isD1Purchase: false,
    };
  }
  const checkoutSignals =
    isVitrineCheckout ||
    (explicitPurchaseVerb && (itemsDetected.length > 0 || explicitQtyMatch)) ||
    (explicitPurchaseVerb && /\b(?:manda o pix|chave pix|pagamento|entrega)\b/.test(norm));

  if (checkoutSignals && !hasNonPurchasableItem && (!isQuestionPhrase || isVitrineCheckout || explicitPurchaseVerb)) {
    return {
      intent: 'PURCHASE_ORDER',
      orderRef,
      itemsDetected,
      totalCents,
      confidence: isVitrineCheckout ? 0.99 : 0.92,
      requiresHuman: false,
      suggestedReply: '',
      source: isVitrineCheckout ? 'vitrine_checkout' : source,
      sourceComponent: detectSourceComponent(raw, isVitrineCheckout),
      matchedKeywords: isVitrineCheckout ? ['checkout vitrine'] : ['intenção de compra'],
      isD1Purchase: true,
    };
  }

  if (escalateOnDoubt && itemsDetected.length === 0) {
    const outOfStockMatch = findBestCatalogProduct(raw, products, { includeOutOfStock: true });
    if (outOfStockMatch) {
      const hasFiniteStock =
        outOfStockMatch.stock !== undefined &&
        outOfStockMatch.stock !== null &&
        Number.isFinite(Number(outOfStockMatch.stock));
      if (outOfStockMatch.autoPausedOutOfStock === true || (hasFiniteStock && Number(outOfStockMatch.stock) <= 0)) {
        return {
          intent: 'HUMAN_ESCALATION',
          orderRef,
          itemsDetected: [],
          totalCents: 0,
          confidence: 0.94,
          requiresHuman: true,
          escalationReason: `Cliente perguntou por item sem estoque: ${outOfStockMatch.name}`,
          suggestedReply: '',
          source,
          sourceComponent: detectSourceComponent(raw, false),
          matchedKeywords: ['sem estoque'],
          isD1Purchase: false,
        };
      }
    }
  }

  const isProductOrStoreQuestion =
    itemsDetected.length > 0 ||
    /\b(?:preco|valor|quanto|cat[aá]l[ao]go|produto|produtos|servico|servicos|tamanho|cor|estoque|disponivel|entrega|frete|prazo|retirada|endereco|horario|pix|chave|cartao|pagamento|foto|fotos|imagem|cupom|cupons|voce tem|voces tem)\b/.test(
      norm,
    );

  if (isProductOrStoreQuestion) {
    if (escalateOnDoubt && itemsDetected.length > 0) {
      const allDetectedOutOfStock = itemsDetected.every((item) => {
        const product = products.find((candidate) => candidate?.id === item.productId || candidate?.sku === item.sku);
        if (!product) return false;
        const hasFiniteStock = product.stock !== undefined && product.stock !== null && Number.isFinite(Number(product.stock));
        return product.autoPausedOutOfStock === true || (hasFiniteStock && Number(product.stock) <= 0);
      });
      if (allDetectedOutOfStock) {
        return {
          intent: 'HUMAN_ESCALATION',
          orderRef,
          itemsDetected,
          totalCents: 0,
          confidence: 0.94,
          requiresHuman: true,
          escalationReason: `Item sem estoque ou pausado: ${itemsDetected.map((i) => i.name).join(', ')}`,
          suggestedReply: '',
          source,
          sourceComponent: detectSourceComponent(raw, false),
          matchedKeywords: ['sem estoque'],
          isD1Purchase: false,
        };
      }
    }
    return {
      intent: 'PRODUCT_QUESTION',
      itemsDetected,
      totalCents,
      confidence: 0.9,
      requiresHuman: false,
      suggestedReply: '',
      source,
      sourceComponent: detectSourceComponent(raw, false),
      matchedKeywords: itemsDetected.map((i) => i.name),
      isD1Purchase: false,
    };
  }

  return {
    intent: 'GENERAL_CHAT',
    itemsDetected: [],
    totalCents: 0,
    confidence: 0.85,
    requiresHuman: false,
    suggestedReply: '',
    source,
    sourceComponent: 'WhatsApp Direto',
    matchedKeywords: [],
    isD1Purchase: false,
  };
}

export function detectUnavailableOrHandoffReply(replyText) {
  const norm = normalizeForMatch(String(replyText || ''));
  if (!norm) return null;

  const falsePositiveContext =
    /\b(?:nao tem problema|nao temos problema|nao tem taxa|nao temos taxa|nao tem frete|nao tem custo|nao tem desconto|nao tem erro|nao tem duvida)\b/.test(
      norm,
    );

  const unavailablePatterns = [
    {
      re: /\b(?:esta em falta|ta em falta|em falta|esgotad[oa]s?|esgotou|indisponivel|indisponiveis|sem estoque|fora de estoque|acabou no estoque)\b/,
      reason: 'Bot informou item em falta ou sem estoque',
      keyword: 'em falta/sem estoque',
    },
    {
      re: /\b(?:nao temos|nao tem|nao trabalhamos com|nao vendemos|nao consta|nao encontrei)\b[^.!?\n]{0,60}\b(?:catalogo|estoque|disponivel|momento|loja|aqui|esse|essa|este|esta|desse|dessa|produto|item|opcao|servico)\b/,
      reason: 'Bot informou que não possui o item solicitado no catálogo',
      keyword: 'não temos no catálogo',
    },
    {
      re: /\b(?:fora do catalogo|nao tenho um valor confirmado|nao tenho essa informacao confirmada|encaminhar sua pergunta a equipe|pedir a equipe|chamar um atendente|chamar a equipe|atendimento humano|transferir para (?:um )?(?:atendente|humano)|passar para (?:um )?(?:atendente|humano))\b/,
      reason: 'Bot encaminhou dúvida ou item indisponível para atendimento humano',
      keyword: 'encaminhamento humano',
    },
  ];

  for (const entry of unavailablePatterns) {
    if (entry.re.test(norm)) {
      if (falsePositiveContext && entry.keyword === 'não temos no catálogo') {
        continue;
      }
      return {
        escalationReason: entry.reason,
        matchedKeyword: entry.keyword,
      };
    }
  }
  return null;
}
