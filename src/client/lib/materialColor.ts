import type { ColorSchemeVariant, ContrastLevel, VisualSettings } from '@shared/types';

// ============================================================================
// Material Design 3 — Exact CAM16 / HCT Color Space & Material You Engine
// Implements Google's Material Color Utilities mathematics (HCT, TonalPalette,
// Quantizer + Score, Blend.harmonize, DynamicScheme variants & contrast levels)
// ============================================================================

export interface HctColor {
  hue: number; // [0, 360)
  chroma: number; // [0, ~120]
  tone: number; // [0, 100] CIE L*
}

export interface WallpaperPalette {
  primarySeed: string;
  swatches: string[];
  averageTone: number;
  isDarkImage: boolean;
}

export interface MaterialTokenSet {
  // Core Accent Roles
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;

  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;

  tertiary: string;
  onTertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;

  error: string;
  onError: string;
  errorContainer: string;
  onErrorContainer: string;

  // Surface Hierarchy (M3 2024+ Tonal Surface Containers)
  surface: string;
  surfaceDim: string;
  surfaceBright: string;
  surfaceContainerLowest: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;

  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  outlineVariant: string;

  inverseSurface: string;
  inverseOnSurface: string;
  inversePrimary: string;
  surfaceTint: string;
  scrim: string;

  // Harmonized Semantic Telemetry Status Roles
  up: string;
  upStrong: string;
  upContainer: string;
  onUpContainer: string;

  warn: string;
  warnStrong: string;
  warnContainer: string;
  onWarnContainer: string;

  down: string;
  downStrong: string;
  downContainer: string;
  onDownContainer: string;

  unknown: string;
  unknownContainer: string;
  onUnknownContainer: string;

  // Seed preview swatches for Admin Studio
  previewPrimary: string;
  previewSecondary: string;
  previewTertiary: string;
  previewNeutral: string;
}

// ----------------------------------------------------------------------------
// CIE / sRGB / CAM16 Viewing Conditions (Standard D65, Yw = 20, L_A ≈ 11.725)
// ----------------------------------------------------------------------------

const WHITE_POINT_D65 = [95.047, 100.0, 108.883] as const;

const SRGB_TO_XYZ = [
  [0.41233895, 0.35762064, 0.18051042],
  [0.2126, 0.7152, 0.0722],
  [0.01932141, 0.11916382, 0.95034478],
] as const;

const XYZ_TO_SRGB = [
  [3.2413774792388685, -1.5376652402851851, -0.49885366846268053],
  [-0.9691452513005321, 1.8758853451067872, 0.04156585616912061],
  [0.05562093689691305, -0.20395524564742123, 1.0571799111220335],
] as const;

const XYZ_TO_CAM16RGB = [
  [0.401288, 0.650173, -0.051461],
  [-0.250268, 1.204414, 0.045854],
  [-0.002079, 0.048952, 0.953127],
] as const;

const CAM16RGB_TO_XYZ = [
  [1.86206786, -1.01125463, 0.14918677],
  [0.38752654, 0.62144744, -0.00897398],
  [-0.0158415, -0.03412294, 1.04996444],
] as const;

// Precompute Standard CAM16 D65 Viewing Conditions
const VC = (() => {
  const [xW, yW, zW] = WHITE_POINT_D65;
  const adaptingLuminance = ((200.0 / Math.PI) * yFromLstar(50.0)) / 100.0;
  const backgroundLstar = 50.0;
  const c = 0.69;
  const nc = 1.0;
  const f = 1.0;

  const rW = xW * XYZ_TO_CAM16RGB[0][0] + yW * XYZ_TO_CAM16RGB[0][1] + zW * XYZ_TO_CAM16RGB[0][2];
  const gW = xW * XYZ_TO_CAM16RGB[1][0] + yW * XYZ_TO_CAM16RGB[1][1] + zW * XYZ_TO_CAM16RGB[1][2];
  const bW = xW * XYZ_TO_CAM16RGB[2][0] + yW * XYZ_TO_CAM16RGB[2][1] + zW * XYZ_TO_CAM16RGB[2][2];

  const d = Math.max(0, Math.min(1, f * (1.0 - (1.0 / 3.6) * Math.exp((-adaptingLuminance - 42.0) / 92.0))));
  const rgbD: [number, number, number] = [
    d * (100.0 / rW) + 1.0 - d,
    d * (100.0 / gW) + 1.0 - d,
    d * (100.0 / bW) + 1.0 - d,
  ];

  const k = 1.0 / (5.0 * adaptingLuminance + 1.0);
  const k4 = k * k * k * k;
  const k4F = 1.0 - k4;
  const fl = k4 * adaptingLuminance + 0.1 * k4F * k4F * Math.cbrt(5.0 * adaptingLuminance);

  const n = yFromLstar(backgroundLstar) / yW;
  const z = 1.48 + Math.sqrt(n);
  const nbb = 0.725 / Math.pow(n, 0.2);
  const ncb = nbb;

  const rgbAFactors = [
    Math.pow((fl * rgbD[0] * rW) / 100.0, 0.42),
    Math.pow((fl * rgbD[1] * gW) / 100.0, 0.42),
    Math.pow((fl * rgbD[2] * bW) / 100.0, 0.42),
  ];
  const rgbA = [
    (400.0 * rgbAFactors[0]) / (rgbAFactors[0] + 27.13),
    (400.0 * rgbAFactors[1]) / (rgbAFactors[1] + 27.13),
    (400.0 * rgbAFactors[2]) / (rgbAFactors[2] + 27.13),
  ];
  const aw = (2.0 * rgbA[0] + rgbA[1] + 0.05 * rgbA[2]) * nbb;

  return { n, aw, nbb, ncb, c, nc, rgbD, fl, z };
})();

function sanitizeDegrees(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function linearized(channel8: number): number {
  const n = channel8 / 255.0;
  if (n <= 0.040449936) return (n / 12.92) * 100.0;
  return Math.pow((n + 0.055) / 1.055, 2.4) * 100.0;
}

function delinearized(linear100: number): number {
  const n = linear100 / 100.0;
  const s = n <= 0.0031308 ? n * 12.92 : 1.055 * Math.pow(n, 1.0 / 2.4) - 0.055;
  return clamp(Math.round(s * 255.0), 0, 255);
}

function labF(t: number): number {
  const e = 216.0 / 24389.0;
  const kappa = 24389.0 / 27.0;
  return t > e ? Math.cbrt(t) : (kappa * t + 16.0) / 116.0;
}

function labInvF(ft: number): number {
  const e = 216.0 / 24389.0;
  const kappa = 24389.0 / 27.0;
  const ft3 = ft * ft * ft;
  return ft3 > e ? ft3 : (116.0 * ft - 16.0) / kappa;
}

export function lstarFromY(y: number): number {
  return 116.0 * labF(y / 100.0) - 16.0;
}

export function yFromLstar(lstar: number): number {
  return 100.0 * labInvF((lstar + 16.0) / 116.0);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [59, 107, 230];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to2 = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/**
 * Forward sRGB -> HCT (CAM16 Hue, CAM16 Chroma, CIE L* Tone)
 */
export function rgbToHct(r: number, g: number, b: number): HctColor {
  const rl = linearized(r);
  const gl = linearized(g);
  const bl = linearized(b);

  const x = SRGB_TO_XYZ[0][0] * rl + SRGB_TO_XYZ[0][1] * gl + SRGB_TO_XYZ[0][2] * bl;
  const y = SRGB_TO_XYZ[1][0] * rl + SRGB_TO_XYZ[1][1] * gl + SRGB_TO_XYZ[1][2] * bl;
  const z = SRGB_TO_XYZ[2][0] * rl + SRGB_TO_XYZ[2][1] * gl + SRGB_TO_XYZ[2][2] * bl;

  const tone = clamp(lstarFromY(y), 0, 100);

  const rC = XYZ_TO_CAM16RGB[0][0] * x + XYZ_TO_CAM16RGB[0][1] * y + XYZ_TO_CAM16RGB[0][2] * z;
  const gC = XYZ_TO_CAM16RGB[1][0] * x + XYZ_TO_CAM16RGB[1][1] * y + XYZ_TO_CAM16RGB[1][2] * z;
  const bC = XYZ_TO_CAM16RGB[2][0] * x + XYZ_TO_CAM16RGB[2][1] * y + XYZ_TO_CAM16RGB[2][2] * z;

  const rD = VC.rgbD[0] * rC;
  const gD = VC.rgbD[1] * gC;
  const bD = VC.rgbD[2] * bC;

  const rAF = Math.pow((VC.fl * Math.abs(rD)) / 100.0, 0.42);
  const gAF = Math.pow((VC.fl * Math.abs(gD)) / 100.0, 0.42);
  const bAF = Math.pow((VC.fl * Math.abs(bD)) / 100.0, 0.42);

  const rA = (Math.sign(rD) * 400.0 * rAF) / (rAF + 27.13);
  const gA = (Math.sign(gD) * 400.0 * gAF) / (gAF + 27.13);
  const bA = (Math.sign(bD) * 400.0 * bAF) / (bAF + 27.13);

  const a = (11.0 * rA + -12.0 * gA + bA) / 11.0;
  const bOp = (rA + gA - 2.0 * bA) / 9.0;
  const u = (20.0 * rA + 20.0 * gA + 21.0 * bA) / 20.0;
  const p2 = (40.0 * rA + 20.0 * gA + bA) / 20.0;

  const atan2 = Math.atan2(bOp, a);
  const hue = sanitizeDegrees((atan2 * 180.0) / Math.PI);

  const ac = p2 * VC.nbb;
  const j = 100.0 * Math.pow(Math.max(0, ac / VC.aw), VC.c * VC.z);

  const huePrime = hue < 20.14 ? hue + 360.0 : hue;
  const eHue = 0.25 * (Math.cos((huePrime * Math.PI) / 180.0 + 2.0) + 3.8);
  const p1 = (50000.0 / 13.0) * eHue * VC.nc * VC.ncb;
  const tVal = (p1 * Math.hypot(a, bOp)) / (u + 0.305);
  const alpha = Math.pow(Math.max(0, tVal), 0.9) * Math.pow(1.64 - Math.pow(0.29, VC.n), 0.73);
  const chroma = alpha * Math.sqrt(Math.max(0, j) / 100.0);

  return { hue, chroma, tone };
}

export function hexToHct(hex: string): HctColor {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHct(r, g, b);
}

/**
 * Inverse CAM16: (J, C, h) -> linear sRGB [0..100] & XYZ Y
 */
function cam16ToLinearRgb(j: number, c: number, h: number): { rl: number; gl: number; bl: number; y: number } {
  const alpha = c === 0 || j <= 0 ? 0 : c / Math.sqrt(j / 100.0);
  const t = Math.pow(alpha / Math.pow(1.64 - Math.pow(0.29, VC.n), 0.73), 1.0 / 0.9);
  const hRad = (h * Math.PI) / 180.0;
  const eHue = 0.25 * (Math.cos(hRad + 2.0) + 3.8);
  const ac = VC.aw * Math.pow(Math.max(0, j) / 100.0, 1.0 / (VC.c * VC.z));
  const p1 = eHue * (50000.0 / 13.0) * VC.nc * VC.ncb;
  const p2 = ac / VC.nbb;

  const hSin = Math.sin(hRad);
  const hCos = Math.cos(hRad);

  const gamma = (23.0 * (p2 + 0.305) * t) / (23.0 * p1 + 11.0 * t * hCos + 108.0 * t * hSin);
  const a = gamma * hCos;
  const b = gamma * hSin;

  const rA = (460.0 * p2 + 451.0 * a + 288.0 * b) / 1403.0;
  const gA = (460.0 * p2 - 891.0 * a - 261.0 * b) / 1403.0;
  const bA = (460.0 * p2 - 220.0 * a - 6300.0 * b) / 1403.0;

  const invCompress = (val: number) => {
    const absV = Math.abs(val);
    const base = Math.max(0, (27.13 * absV) / Math.max(1e-6, 400.0 - absV));
    return Math.sign(val) * (100.0 / VC.fl) * Math.pow(base, 1.0 / 0.42);
  };

  const rC = invCompress(rA) / VC.rgbD[0];
  const gC = invCompress(gA) / VC.rgbD[1];
  const bC = invCompress(bA) / VC.rgbD[2];

  const x = CAM16RGB_TO_XYZ[0][0] * rC + CAM16RGB_TO_XYZ[0][1] * gC + CAM16RGB_TO_XYZ[0][2] * bC;
  const y = CAM16RGB_TO_XYZ[1][0] * rC + CAM16RGB_TO_XYZ[1][1] * gC + CAM16RGB_TO_XYZ[1][2] * bC;
  const z = CAM16RGB_TO_XYZ[2][0] * rC + CAM16RGB_TO_XYZ[2][1] * gC + CAM16RGB_TO_XYZ[2][2] * bC;

  const rl = XYZ_TO_SRGB[0][0] * x + XYZ_TO_SRGB[0][1] * y + XYZ_TO_SRGB[0][2] * z;
  const gl = XYZ_TO_SRGB[1][0] * x + XYZ_TO_SRGB[1][1] * y + XYZ_TO_SRGB[1][2] * z;
  const bl = XYZ_TO_SRGB[2][0] * x + XYZ_TO_SRGB[2][1] * y + XYZ_TO_SRGB[2][2] * z;

  return { rl, gl, bl, y };
}

function solveJForTone(hue: number, chroma: number, targetY: number): { rl: number; gl: number; bl: number; inGamut: boolean } {
  let lo = 0.0;
  let hi = 100.0;
  let best = { rl: 0, gl: 0, bl: 0, y: 0 };

  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    best = cam16ToLinearRgb(mid, chroma, hue);
    if (best.y < targetY) lo = mid;
    else hi = mid;
    if (Math.abs(best.y - targetY) < 0.005) break;
  }

  const eps = 0.02;
  const inGamut =
    best.rl >= -eps && best.rl <= 100 + eps && best.gl >= -eps && best.gl <= 100 + eps && best.bl >= -eps && best.bl <= 100 + eps;
  return { rl: best.rl, gl: best.gl, bl: best.bl, inGamut };
}

// Cache HCT -> Hex results for instantaneous live slider scrubbing
const hctCache = new Map<string, string>();

/**
 * Exact HCT -> sRGB Hex Solver:
 * Preserves exact CIE L* Tone and CAM16 Hue, maximizing CAM16 Chroma up to target within sRGB gamut.
 */
export function hctToHex(hue: number, chroma: number, tone: number): string {
  const h = sanitizeDegrees(hue);
  const c = Math.max(0, chroma);
  const t = clamp(tone, 0, 100);

  if (t <= 0.05) return '#000000';
  if (t >= 99.95) return '#ffffff';

  const key = `${Math.round(h * 2)}:${Math.round(c * 2)}:${Math.round(t * 2)}`;
  const cached = hctCache.get(key);
  if (cached) return cached;

  const targetY = yFromLstar(t);
  if (c < 0.25) {
    const v = delinearized(targetY);
    const out = rgbToHex(v, v, v);
    hctCache.set(key, out);
    return out;
  }

  // First check requested chroma directly
  const direct = solveJForTone(h, c, targetY);
  let chosen = direct;

  if (!direct.inGamut) {
    // Binary search maximum achievable in-gamut chroma at exact Hue & Tone
    let lo = 0;
    let hi = c;
    chosen = { rl: targetY, gl: targetY, bl: targetY, inGamut: true };
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const attempt = solveJForTone(h, mid, targetY);
      if (attempt.inGamut) {
        chosen = attempt;
        lo = mid;
      } else {
        hi = mid;
      }
    }
  }

  const out = rgbToHex(
    delinearized(clamp(chosen.rl, 0, 100)),
    delinearized(clamp(chosen.gl, 0, 100)),
    delinearized(clamp(chosen.bl, 0, 100))
  );

  if (hctCache.size > 2500) hctCache.clear();
  hctCache.set(key, out);
  return out;
}

/**
 * Material 3 Color Harmonization (Blend.harmonize):
 * Gently shifts a semantic hue toward the dynamic theme's primary hue without losing identity.
 */
function harmonizeHue(designHue: number, sourceHue: number, factor = 0.35, maxShift = 15): number {
  const diff = sanitizeDegrees(sourceHue - designHue);
  const signedDiff = diff > 180 ? diff - 360 : diff;
  const shift = clamp(signedDiff * factor, -maxShift, maxShift);
  return sanitizeDegrees(designHue + shift);
}

// ----------------------------------------------------------------------------
// Material 3 Tonal Palette & Dynamic Scheme Builder
// ----------------------------------------------------------------------------

interface PaletteSpec {
  primaryHue: number;
  primaryChroma: number;
  secondaryHue: number;
  secondaryChroma: number;
  tertiaryHue: number;
  tertiaryChroma: number;
  neutralHue: number;
  neutralChroma: number;
  neutralVariantHue: number;
  neutralVariantChroma: number;
}

function getSchemePalettes(
  seed: HctColor,
  variant: ColorSchemeVariant,
  strengthPct: number
): PaletteSpec {
  const h = seed.hue;
  // Strength 0..100 maps smoothly: 0 -> neutral minimalist, 75 -> canonical M3, 100 -> lush expressive
  const s = clamp(strengthPct, 0, 100);
  const accentScale = s === 0 ? 0.14 : 0.22 + (s / 100) * 1.12; // at 75 -> 1.06, at 100 -> 1.34
  const surfaceScale = (s / 100) * 1.35; // controls how much wallpaper hue tints surface containers!

  const baseChroma = Math.max(seed.chroma, 28);

  switch (variant) {
    case 'expressive': {
      // M3 Expressive: anchor primary to wallpaper's dominant hue, dynamic complementary secondary & tertiary
      return {
        primaryHue: h,
        primaryChroma: clamp(Math.max(44, baseChroma * 0.95) * accentScale, 6, 84),
        secondaryHue: sanitizeDegrees(h + 38),
        secondaryChroma: clamp(22 * accentScale, 4, 42),
        tertiaryHue: sanitizeDegrees(h + 125),
        tertiaryChroma: clamp(34 * accentScale, 5, 58),
        neutralHue: sanitizeDegrees(h + 12),
        neutralChroma: clamp(8 * surfaceScale, 0, 14),
        neutralVariantHue: sanitizeDegrees(h + 12),
        neutralVariantChroma: clamp(12 * surfaceScale, 0, 18),
      };
    }
    case 'vibrant': {
      return {
        primaryHue: h,
        primaryChroma: clamp(Math.max(58, baseChroma * 1.15) * accentScale, 8, 96),
        secondaryHue: sanitizeDegrees(h + 18),
        secondaryChroma: clamp(26 * accentScale, 5, 48),
        tertiaryHue: sanitizeDegrees(h + 42),
        tertiaryChroma: clamp(36 * accentScale, 6, 62),
        neutralHue: h,
        neutralChroma: clamp(10 * surfaceScale, 0, 16),
        neutralVariantHue: h,
        neutralVariantChroma: clamp(14 * surfaceScale, 0, 20),
      };
    }
    case 'fidelity': {
      return {
        primaryHue: h,
        primaryChroma: clamp(seed.chroma * (0.3 + (s / 100) * 0.95), 4, 96),
        secondaryHue: h,
        secondaryChroma: clamp(Math.max(seed.chroma * 0.42, 12) * accentScale, 4, 44),
        tertiaryHue: sanitizeDegrees(h + 60),
        tertiaryChroma: clamp(Math.max(seed.chroma * 0.55, 18) * accentScale, 4, 52),
        neutralHue: h,
        neutralChroma: clamp(Math.min(seed.chroma * 0.16, 10) * surfaceScale, 0, 14),
        neutralVariantHue: h,
        neutralVariantChroma: clamp(Math.min(seed.chroma * 0.24, 14) * surfaceScale, 0, 18),
      };
    }
    case 'neutral': {
      return {
        primaryHue: h,
        primaryChroma: clamp(18 * accentScale, 3, 28),
        secondaryHue: h,
        secondaryChroma: clamp(10 * accentScale, 2, 18),
        tertiaryHue: sanitizeDegrees(h + 48),
        tertiaryChroma: clamp(16 * accentScale, 2, 24),
        neutralHue: h,
        neutralChroma: clamp(3 * surfaceScale, 0, 6),
        neutralVariantHue: h,
        neutralVariantChroma: clamp(5 * surfaceScale, 0, 9),
      };
    }
    case 'tonal_spot':
    default: {
      return {
        primaryHue: h,
        primaryChroma: clamp(40 * accentScale, 6, 72),
        secondaryHue: h,
        secondaryChroma: clamp(16 * accentScale, 3, 32),
        tertiaryHue: sanitizeDegrees(h + 60),
        tertiaryChroma: clamp(26 * accentScale, 4, 46),
        neutralHue: h,
        neutralChroma: clamp(6 * surfaceScale, 0, 11),
        neutralVariantHue: h,
        neutralVariantChroma: clamp(9 * surfaceScale, 0, 14),
      };
    }
  }
}

export function buildMaterialTheme(
  seedHex: string,
  mode: 'light' | 'dark',
  visual: Pick<VisualSettings, 'color_strength' | 'color_scheme_variant' | 'contrast_level'>
): MaterialTokenSet {
  const seed = hexToHct(seedHex);
  const spec = getSchemePalettes(seed, visual.color_scheme_variant, visual.color_strength);
  const contrast: ContrastLevel = visual.contrast_level;

  const P = (tone: number) => hctToHex(spec.primaryHue, spec.primaryChroma, tone);
  const S = (tone: number) => hctToHex(spec.secondaryHue, spec.secondaryChroma, tone);
  const T = (tone: number) => hctToHex(spec.tertiaryHue, spec.tertiaryChroma, tone);
  const N = (tone: number) => hctToHex(spec.neutralHue, spec.neutralChroma, tone);
  const NV = (tone: number) => hctToHex(spec.neutralVariantHue, spec.neutralVariantChroma, tone);

  // Harmonized Semantic Status Palettes (shift subtly toward wallpaper hue)
  const harmStrength = clamp(visual.color_strength / 100, 0, 1) * 0.35;
  const upHue = harmonizeHue(148, spec.primaryHue, harmStrength, 14);
  const warnHue = harmonizeHue(58, spec.primaryHue, harmStrength, 12);
  const errHue = harmonizeHue(25, spec.primaryHue, harmStrength, 10);

  const E = (tone: number) => hctToHex(errHue, 74, tone);
  const U = (tone: number) => hctToHex(upHue, 56, tone);
  const W = (tone: number) => hctToHex(warnHue, 64, tone);

  const isDark = mode === 'dark';

  // Contrast-aware Tone Offsets matching M3 Accessibility Guidelines
  const cDelta = contrast === 'high' ? 10 : contrast === 'medium' ? 5 : 0;

  if (!isDark) {
    return {
      primary: P(40 - cDelta),
      onPrimary: P(100),
      primaryContainer: P(90 - (contrast === 'high' ? 8 : 0)),
      onPrimaryContainer: P(10),

      secondary: S(40 - cDelta),
      onSecondary: S(100),
      secondaryContainer: S(90 - (contrast === 'high' ? 6 : 0)),
      onSecondaryContainer: S(10),

      tertiary: T(40 - cDelta),
      onTertiary: T(100),
      tertiaryContainer: T(90 - (contrast === 'high' ? 6 : 0)),
      onTertiaryContainer: T(10),

      error: E(40 - cDelta),
      onError: E(100),
      errorContainer: E(90),
      onErrorContainer: E(10),

      surface: N(98),
      surfaceDim: N(87),
      surfaceBright: N(98),
      surfaceContainerLowest: N(100),
      surfaceContainerLow: N(96),
      surfaceContainer: N(94),
      surfaceContainerHigh: N(92),
      surfaceContainerHighest: N(90),

      onSurface: N(contrast === 'high' ? 0 : 10),
      onSurfaceVariant: NV(30 - cDelta),
      outline: NV(50 - cDelta),
      outlineVariant: NV(80 - (contrast === 'high' ? 24 : contrast === 'medium' ? 12 : 0)),

      inverseSurface: N(20),
      inverseOnSurface: N(95),
      inversePrimary: P(80),
      surfaceTint: P(40),
      scrim: '#000000',

      up: U(38 - cDelta / 2),
      upStrong: U(46),
      upContainer: U(92),
      onUpContainer: U(12),

      warn: W(42 - cDelta / 2),
      warnStrong: W(52),
      warnContainer: W(92),
      onWarnContainer: W(14),

      down: E(40 - cDelta / 2),
      downStrong: E(48),
      downContainer: E(92),
      onDownContainer: E(12),

      unknown: NV(46),
      unknownContainer: NV(92),
      onUnknownContainer: NV(20),

      previewPrimary: P(45),
      previewSecondary: S(52),
      previewTertiary: T(50),
      previewNeutral: N(90),
    };
  }

  return {
    primary: P(80 + cDelta),
    onPrimary: P(20 - (contrast === 'high' ? 10 : 0)),
    primaryContainer: P(30 + (contrast === 'high' ? 8 : 0)),
    onPrimaryContainer: P(92),

    secondary: S(80 + cDelta),
    onSecondary: S(20 - (contrast === 'high' ? 10 : 0)),
    secondaryContainer: S(30 + (contrast === 'high' ? 6 : 0)),
    onSecondaryContainer: S(92),

    tertiary: T(80 + cDelta),
    onTertiary: T(20 - (contrast === 'high' ? 10 : 0)),
    tertiaryContainer: T(30 + (contrast === 'high' ? 6 : 0)),
    onTertiaryContainer: T(92),

    error: E(80 + cDelta),
    onError: E(20),
    errorContainer: E(30),
    onErrorContainer: E(92),

    surface: N(6),
    surfaceDim: N(6),
    surfaceBright: N(24),
    surfaceContainerLowest: N(4),
    surfaceContainerLow: N(10),
    surfaceContainer: N(12),
    surfaceContainerHigh: N(17),
    surfaceContainerHighest: N(22),

    onSurface: N(contrast === 'high' ? 100 : 90),
    onSurfaceVariant: NV(80 + cDelta),
    outline: NV(60 + cDelta),
    outlineVariant: NV(30 + (contrast === 'high' ? 22 : contrast === 'medium' ? 10 : 0)),

    inverseSurface: N(90),
    inverseOnSurface: N(20),
    inversePrimary: P(40),
    surfaceTint: P(80),
    scrim: '#000000',

    up: U(76 + cDelta / 2),
    upStrong: U(68),
    upContainer: U(24),
    onUpContainer: U(90),

    warn: W(80 + cDelta / 2),
    warnStrong: W(72),
    warnContainer: W(26),
    onWarnContainer: W(92),

    down: E(78 + cDelta / 2),
    downStrong: E(66),
    downContainer: E(26),
    onDownContainer: E(92),

    unknown: NV(70),
    unknownContainer: NV(24),
    onUnknownContainer: NV(88),

    previewPrimary: P(74),
    previewSecondary: S(66),
    previewTertiary: T(72),
    previewNeutral: N(20),
  };
}

/**
 * Apply complete Material Design 3 token system & visual CSS variables onto :root
 */
export function applyMaterialThemeToDocument(
  tokens: MaterialTokenSet,
  mode: 'light' | 'dark',
  visual: VisualSettings,
  hasBackground: boolean
): void {
  const root = document.documentElement;
  const s = root.style;

  s.setProperty('--md-sys-color-primary', tokens.primary);
  s.setProperty('--md-sys-color-on-primary', tokens.onPrimary);
  s.setProperty('--md-sys-color-primary-container', tokens.primaryContainer);
  s.setProperty('--md-sys-color-on-primary-container', tokens.onPrimaryContainer);

  s.setProperty('--md-sys-color-secondary', tokens.secondary);
  s.setProperty('--md-sys-color-on-secondary', tokens.onSecondary);
  s.setProperty('--md-sys-color-secondary-container', tokens.secondaryContainer);
  s.setProperty('--md-sys-color-on-secondary-container', tokens.onSecondaryContainer);

  s.setProperty('--md-sys-color-tertiary', tokens.tertiary);
  s.setProperty('--md-sys-color-on-tertiary', tokens.onTertiary);
  s.setProperty('--md-sys-color-tertiary-container', tokens.tertiaryContainer);
  s.setProperty('--md-sys-color-on-tertiary-container', tokens.onTertiaryContainer);

  s.setProperty('--md-sys-color-error', tokens.error);
  s.setProperty('--md-sys-color-on-error', tokens.onError);
  s.setProperty('--md-sys-color-error-container', tokens.errorContainer);
  s.setProperty('--md-sys-color-on-error-container', tokens.onErrorContainer);

  s.setProperty('--md-sys-color-surface', tokens.surface);
  s.setProperty('--md-sys-color-surface-dim', tokens.surfaceDim);
  s.setProperty('--md-sys-color-surface-bright', tokens.surfaceBright);
  s.setProperty('--md-sys-color-surface-container-lowest', tokens.surfaceContainerLowest);
  s.setProperty('--md-sys-color-surface-container-low', tokens.surfaceContainerLow);
  s.setProperty('--md-sys-color-surface-container', tokens.surfaceContainer);
  s.setProperty('--md-sys-color-surface-container-high', tokens.surfaceContainerHigh);
  s.setProperty('--md-sys-color-surface-container-highest', tokens.surfaceContainerHighest);

  s.setProperty('--md-sys-color-on-surface', tokens.onSurface);
  s.setProperty('--md-sys-color-on-surface-variant', tokens.onSurfaceVariant);
  s.setProperty('--md-sys-color-outline', tokens.outline);
  s.setProperty('--md-sys-color-outline-variant', tokens.outlineVariant);

  s.setProperty('--md-sys-color-inverse-surface', tokens.inverseSurface);
  s.setProperty('--md-sys-color-inverse-on-surface', tokens.inverseOnSurface);
  s.setProperty('--md-sys-color-inverse-primary', tokens.inversePrimary);
  s.setProperty('--md-sys-color-surface-tint', tokens.surfaceTint);
  s.setProperty('--md-sys-color-scrim', tokens.scrim);

  s.setProperty('--pp-up', tokens.up);
  s.setProperty('--pp-up-strong', tokens.upStrong);
  s.setProperty('--pp-up-container', tokens.upContainer);
  s.setProperty('--pp-on-up-container', tokens.onUpContainer);

  s.setProperty('--pp-warn', tokens.warn);
  s.setProperty('--pp-warn-strong', tokens.warnStrong);
  s.setProperty('--pp-warn-container', tokens.warnContainer);
  s.setProperty('--pp-on-warn-container', tokens.onWarnContainer);

  s.setProperty('--pp-down', tokens.down);
  s.setProperty('--pp-down-strong', tokens.downStrong);
  s.setProperty('--pp-down-container', tokens.downContainer);
  s.setProperty('--pp-on-down-container', tokens.onDownContainer);

  s.setProperty('--pp-unknown', tokens.unknown);
  s.setProperty('--pp-unknown-container', tokens.unknownContainer);
  s.setProperty('--pp-on-unknown-container', tokens.onUnknownContainer);

  // Dynamic Visual & Background Parameters
  const radiusScale = clamp(visual.card_radius_scale, 60, 140) / 100;
  const elevScale = clamp(visual.elevation_intensity, 0, 150) / 100;

  s.setProperty('--md-radius-scale', radiusScale.toFixed(3));
  s.setProperty('--md-elev-scale', elevScale.toFixed(3));
  s.setProperty('--md-bg-blur', `${clamp(visual.bg_blur_px, 0, 40)}px`);
  s.setProperty('--md-bg-brightness', `${clamp(visual.bg_brightness, 30, 140)}%`);
  s.setProperty('--md-bg-saturation', `${clamp(visual.bg_saturation, 0, 200)}%`);
  s.setProperty('--md-bg-scrim-opacity', `${clamp(visual.bg_scrim_opacity, 0, 92)}%`);
  s.setProperty('--md-bg-position', visual.bg_position || 'center');
  s.setProperty('--md-card-opacity', `${clamp(visual.card_opacity, 40, 100)}%`);
  s.setProperty('--md-card-blur', `${clamp(visual.card_blur_px, 0, 36)}px`);

  // Typography Preset
  root.setAttribute('data-font', visual.font_preset || 'm3_expressive');
  root.setAttribute('data-motion', visual.motion_enabled ? 'on' : 'off');
  root.setAttribute('data-has-bg', hasBackground ? '1' : '0');

  // Update browser theme-color meta tag for immersive Material You chrome
  const metaTheme = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (metaTheme) {
    metaTheme.content = mode === 'dark' ? tokens.surfaceContainer : tokens.surface;
  }
}

// ----------------------------------------------------------------------------
// Material You Wallpaper Color Quantizer & Scorer
// Extracts top harmonious candidate seed colors directly from any wallpaper URL
// ----------------------------------------------------------------------------

const paletteMemoryCache = new Map<string, WallpaperPalette>();
const PALETTE_STORAGE_PREFIX = 'pp_m3_palette_v2:';

function readCachedPalette(url: string): WallpaperPalette | null {
  const mem = paletteMemoryCache.get(url);
  if (mem) return mem;
  try {
    const raw = sessionStorage.getItem(PALETTE_STORAGE_PREFIX + url);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WallpaperPalette;
    if (parsed && typeof parsed.primarySeed === 'string' && Array.isArray(parsed.swatches)) {
      paletteMemoryCache.set(url, parsed);
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedPalette(url: string, palette: WallpaperPalette): void {
  paletteMemoryCache.set(url, palette);
  try {
    sessionStorage.setItem(PALETTE_STORAGE_PREFIX + url, JSON.stringify(palette));
  } catch {
    // ignore quota errors
  }
}

function loadCorsImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function scoreQuantizedPixels(data: Uint8ClampedArray): WallpaperPalette {
  // 5-bit per channel RGB quantization histogram (32^3 = 32768 bins)
  const counts = new Map<number, { count: number; rSum: number; gSum: number; bSum: number }>();
  let totalPixels = 0;
  let totalLuma = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 180) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    totalPixels++;
    totalLuma += 0.2126 * r + 0.7152 * g + 0.0722 * b;

    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const entry = counts.get(key);
    if (entry) {
      entry.count++;
      entry.rSum += r;
      entry.gSum += g;
      entry.bSum += b;
    } else {
      counts.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
    }
  }

  if (totalPixels === 0) {
    return { primarySeed: '#3B6BE6', swatches: ['#3B6BE6'], averageTone: 50, isDarkImage: false };
  }

  const avgTone = clamp((totalLuma / totalPixels / 255) * 100, 0, 100);

  // Convert top populated buckets to HCT & build 360° hue population histogram
  const clusters = Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 160);

  const huePopulation = new Float64Array(360);
  const hctClusters: Array<{ hex: string; hct: HctColor; count: number }> = [];
  let populationSum = 0;

  for (const c of clusters) {
    const r = Math.round(c.rSum / c.count);
    const g = Math.round(c.gSum / c.count);
    const b = Math.round(c.bSum / c.count);
    const hct = rgbToHct(r, g, b);
    const hueIdx = Math.floor(hct.hue) % 360;
    huePopulation[hueIdx] += c.count;
    populationSum += c.count;
    hctClusters.push({ hex: rgbToHex(r, g, b), hct, count: c.count });
  }

  // Smooth excited hue proportions across ±15° window (exact Material You Score algorithm)
  const excitedProportions = new Float64Array(360);
  for (let hue = 0; hue < 360; hue++) {
    const prop = huePopulation[hue] / Math.max(1, populationSum);
    if (prop === 0) continue;
    for (let d = -14; d <= 15; d++) {
      const neighbor = (hue + d + 360) % 360;
      excitedProportions[neighbor] += prop;
    }
  }

  // Score each candidate cluster
  const scored: Array<{ hex: string; hct: HctColor; score: number }> = [];
  for (const item of hctClusters) {
    const { hue, chroma, tone } = item.hct;
    // Filter out muddy/extreme outliers for primary selection
    if (chroma < 5 || tone < 8 || tone > 95) continue;
    const proportion = excitedProportions[Math.floor(hue) % 360];
    if (proportion < 0.008) continue;

    const proportionScore = proportion * 100.0 * 0.7;
    const chromaWeight = chroma < 48 ? 0.1 : 0.3;
    const chromaScore = (chroma - 48) * chromaWeight;
    // Mild preference for pleasant mid-tones (25..78) so seed chroma isn't crushed
    const toneBonus = tone >= 22 && tone <= 80 ? 3.5 : 0;
    scored.push({
      hex: item.hex,
      hct: item.hct,
      score: proportionScore + chromaScore + toneBonus,
    });
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate selected seeds by angular hue separation (30° -> 18° -> 10°)
  const chosen: Array<{ hex: string; hct: HctColor }> = [];
  for (const minDiff of [30, 18, 10]) {
    for (const candidate of scored) {
      if (chosen.length >= 5) break;
      const tooClose = chosen.some((c) => {
        const d = Math.abs(c.hct.hue - candidate.hct.hue);
        return Math.min(d, 360 - d) < minDiff;
      });
      if (!tooClose) {
        // Normalize swatch tone slightly for pleasant preview display while keeping exact seed hue/chroma
        chosen.push({ hex: candidate.hex, hct: candidate.hct });
      }
    }
    if (chosen.length >= 5) break;
  }

  // Fallback for purely grayscale/monochrome wallpapers
  if (chosen.length === 0 && hctClusters.length > 0) {
    const dominant = hctClusters[0];
    chosen.push({ hex: dominant.hex, hct: dominant.hct });
  }

  const swatches = chosen.map((c) => c.hex);
  return {
    primarySeed: swatches[0] || '#3B6BE6',
    swatches: swatches.length > 0 ? swatches : ['#3B6BE6'],
    averageTone: avgTone,
    isDarkImage: avgTone < 46,
  };
}

async function extractPaletteFromLoadedSrc(src: string): Promise<WallpaperPalette> {
  const img = await loadCorsImage(src);
  const dim = 96;
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(img, 0, 0, dim, dim);
  const pixels = ctx.getImageData(0, 0, dim, dim).data;
  return scoreQuantizedPixels(pixels);
}

async function fetchImageAsBlobUrl(url: string): Promise<string> {
  const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
  if (!res.ok) throw new Error(`Image fetch failed (${res.status})`);
  const blob = await res.blob();
  if (!blob.size) throw new Error('Empty image blob');
  return URL.createObjectURL(blob);
}

export interface ResolvedWallpaperResult {
  palette: WallpaperPalette;
  displayUrl: string;
  revoke: () => void;
}

/**
 * Loads wallpaper and extracts Material You HCT palette according to mode:
 * - 'client': User-side live fetch (no cache) into a single Blob URL so random/PHP dynamic
 *   wallpapers ALWAYS display and extract from the exact same image on every page load!
 * - 'server': Uses cached server proxy + sessionStorage cache for fast static wallpapers.
 */
export async function resolveWallpaperAndPalette(
  imageUrl: string,
  options: {
    mode: 'client' | 'server';
    serverProxyUrl?: string;
    nocacheProxyUrl?: string;
  }
): Promise<ResolvedWallpaperResult> {
  const trimmed = imageUrl.trim();
  const noop = () => undefined;
  if (!trimmed) {
    return {
      palette: { primarySeed: '#3B6BE6', swatches: ['#3B6BE6'], averageTone: 50, isDarkImage: false },
      displayUrl: '',
      revoke: noop,
    };
  }

  // Data URI or same-origin relative path: direct fast extraction
  if (trimmed.startsWith('data:') || trimmed.startsWith('/')) {
    const palette = await extractPaletteFromLoadedSrc(trimmed);
    return { palette, displayUrl: trimmed, revoke: noop };
  }

  if (options.mode === 'client') {
    // 1. Try pure client-side direct fetch (zero Worker traffic, 1 request for random PHP wallpaper)
    try {
      const blobUrl = await fetchImageAsBlobUrl(trimmed);
      try {
        const palette = await extractPaletteFromLoadedSrc(blobUrl);
        return {
          palette,
          displayUrl: blobUrl,
          revoke: () => URL.revokeObjectURL(blobUrl),
        };
      } catch (err) {
        URL.revokeObjectURL(blobUrl);
        throw err;
      }
    } catch {
      // 2. If external PHP host omits CORS headers, fetch once via no-cache proxy into a single Blob URL
      //    so BOTH the background layer and canvas extraction still use the EXACT same random image!
      if (options.nocacheProxyUrl) {
        const blobUrl = await fetchImageAsBlobUrl(options.nocacheProxyUrl);
        try {
          const palette = await extractPaletteFromLoadedSrc(blobUrl);
          return {
            palette,
            displayUrl: blobUrl,
            revoke: () => URL.revokeObjectURL(blobUrl),
          };
        } catch (err) {
          URL.revokeObjectURL(blobUrl);
          throw err;
        }
      }
      throw new Error('Client-side wallpaper color extraction failed');
    }
  }

  // 'server' mode (cached static wallpaper)
  const cached = readCachedPalette(trimmed);
  if (cached) {
    return { palette: cached, displayUrl: trimmed, revoke: noop };
  }

  const primarySrc = options.serverProxyUrl || trimmed;
  try {
    const palette = await extractPaletteFromLoadedSrc(primarySrc);
    writeCachedPalette(trimmed, palette);
    return { palette, displayUrl: trimmed, revoke: noop };
  } catch {
    const palette = await extractPaletteFromLoadedSrc(trimmed);
    writeCachedPalette(trimmed, palette);
    return { palette, displayUrl: trimmed, revoke: noop };
  }
}
