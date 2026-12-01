import { parseBrlCentsInText } from './parse-brl-cents-in-text.mjs';

export function hasPriceHallucination(replyText, { products = [], classification, profile }) {
  const mentionedCents = parseBrlCentsInText(replyText);
  if (mentionedCents.length === 0) return false;

  const allowedCents = new Set();
  const discountPct = Math.max(0, Math.min(90, Number(profile?.payment?.pixDiscountPercent) || 0));
  const deliveryFeeCents =
    profile?.delivery?.deliveryEnabled !== false
      ? Math.max(0, Number(profile?.delivery?.defaultFeeCents) || 0)
      : 0;

  if (deliveryFeeCents > 0) allowedCents.add(deliveryFeeCents);
  const freeThresholdCents = Math.max(0, Number(profile?.shipping?.freeShippingThresholdCents) || 0);
  if (freeThresholdCents > 0) allowedCents.add(freeThresholdCents);

  for (const prod of products) {
    const pCents = Math.max(0, Math.round(Number(prod.priceCents) || 0));
    if (pCents > 0 && prod.priceConfirmed !== false) {
      allowedCents.add(pCents);
      allowedCents.add(pCents + deliveryFeeCents);
      if (discountPct > 0) {
        allowedCents.add(Math.round(pCents * (1 - discountPct / 100)));
      }
    }
  }

  for (const item of classification?.itemsDetected || []) {
    const unit = Math.max(0, Math.round(Number(item.unitPriceCents) || 0));
    const line = Math.max(0, Math.round(Number(item.lineTotalCents) || 0));
    if (unit > 0 && item.priceConfirmed !== false) allowedCents.add(unit);
    if (line > 0 && item.priceConfirmed !== false) {
      allowedCents.add(line);
      allowedCents.add(line + deliveryFeeCents);
    }
  }

  if (classification?.totalCents > 0) {
    allowedCents.add(classification.totalCents);
    allowedCents.add(classification.totalCents + deliveryFeeCents);
    if (discountPct > 0) {
      const discountedSub = Math.round(classification.totalCents * (1 - discountPct / 100));
      allowedCents.add(discountedSub);
      allowedCents.add(discountedSub + deliveryFeeCents);
    }
  }

  for (const cents of mentionedCents) {
    let matchesAllowed = false;
    for (const ok of allowedCents) {
      if (Math.abs(cents - ok) <= 5) {
        matchesAllowed = true;
        break;
      }
    }
    if (!matchesAllowed) return true;
  }
  return false;
}
