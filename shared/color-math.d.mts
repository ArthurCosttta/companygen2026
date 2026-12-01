export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function clampChannel(val: number): number;
export function rgbToHex(r: number, g: number, b: number): string;
export function hexToRgb(hex: string, fallback?: RgbColor): RgbColor;
export function mixHexColor(hexA: string, hexB: string, weightB?: number, fallback?: RgbColor): string;
export function relativeLuminanceRgb(r: number, g: number, b: number): number;
export function relativeLuminanceHex(hex: string, fallback?: RgbColor): number;
export function contrastRatioHex(
  hexA: string,
  hexB: string,
  options?: { fallback?: RgbColor; decimals?: number }
): number;
export function clampSurfaceToLightOnly(hex: string, minLuminance?: number): string;
