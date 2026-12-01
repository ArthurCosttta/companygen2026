/**
 * Single Source of Truth for sRGB hex parsing, luminance, color mixing, and WCAG 2.1 contrast ratio.
 */

export function clampChannel(val) {
  return Math.max(0, Math.min(255, Math.round(Number(val) || 0)));
}

export function rgbToHex(r, g, b) {
  const rr = clampChannel(r).toString(16).padStart(2, '0');
  const gg = clampChannel(g).toString(16).padStart(2, '0');
  const bb = clampChannel(b).toString(16).padStart(2, '0');
  return `#${rr}${gg}${bb}`.toUpperCase();
}

export function hexToRgb(hex, fallback = { r: 17, g: 24, b: 39 }) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16) || 0,
      g: parseInt(clean.slice(2, 4), 16) || 0,
      b: parseInt(clean.slice(4, 6), 16) || 0,
    };
  }
  return { ...fallback };
}

export function mixHexColor(hexA, hexB, weightB = 0.5, fallback = { r: 15, g: 23, b: 42 }) {
  const a = hexToRgb(hexA, fallback);
  const b = hexToRgb(hexB, fallback);
  const w = Math.max(0, Math.min(1, Number(weightB) || 0));
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w,
  );
}

export function relativeLuminanceRgb(r, g, b) {
  const toLinear = (c) => {
    const s = clampChannel(c) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function relativeLuminanceHex(hex, fallback) {
  const { r, g, b } = hexToRgb(hex, fallback);
  return relativeLuminanceRgb(r, g, b);
}

export function contrastRatioHex(hexA, hexB, options = {}) {
  const fallback = options?.fallback;
  const l1 = relativeLuminanceHex(hexA, fallback);
  const lo = Math.min(l1, relativeLuminanceHex(hexB, fallback));
  const hi = Math.max(l1, relativeLuminanceHex(hexB, fallback));
  const ratio = (hi + 0.05) / (lo + 0.05);
  return options?.decimals != null ? Number(ratio.toFixed(options.decimals)) : ratio;
}

export function clampSurfaceToLightOnly(hex, minLuminance = 0.75) {
  const clean = String(hex || '#FFFFFF').trim();
  if (relativeLuminanceHex(clean) >= minLuminance) {
    const { r, g, b } = hexToRgb(clean);
    return rgbToHex(r, g, b);
  }
  for (let w = 0.1; w <= 1.001; w += 0.05) {
    const mixed = mixHexColor(clean, '#FFFFFF', Math.min(1, w));
    if (relativeLuminanceHex(mixed) >= minLuminance) {
      return mixed;
    }
  }
  return '#FFFFFF';
}
