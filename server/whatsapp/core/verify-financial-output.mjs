import { hasPriceHallucination } from './has-price-hallucination.mjs';

export function verifyFinancialOutput(replyText, { products = [], classification, profile } = {}) {
  if (hasPriceHallucination(replyText, { products, classification, profile })) {
    return { valid: false, reason: 'monetary_mismatch' };
  }
  const withoutUrls = String(replyText || '').replace(/https?:\/\/\S+/g, '');
  const pctMatches = Array.from(withoutUrls.matchAll(/(\d{1,3})\s*%/g));
  if (pctMatches.length > 0) {
    const pixPct = Math.max(
      0,
      Math.min(
        90,
        Number(profile?.payment?.pixDiscountPercent ?? profile?.delivery?.pixDiscountPct) || 0,
      ),
    );
    const couponPcts = Array.isArray(profile?.coupons)
      ? profile.coupons
          .filter((c) => c && c.active !== false)
          .map((c) => Math.max(0, Math.min(90, Number(c.discountPercent) || 0)))
      : [];
    const allowedPcts = new Set([pixPct, ...couponPcts].filter((n) => n > 0));
    for (const m of pctMatches) {
      const val = Number(m[1]);
      if (val > 0 && !allowedPcts.has(val)) {
        return { valid: false, reason: 'discount_percent_mismatch' };
      }
    }
  }
  return { valid: true, reason: null };
}
