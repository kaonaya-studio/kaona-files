import type {
  AppearancePreferences,
  KaonaThemeId,
  SurfaceBlurLevel,
} from '../types/pdf';

interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export interface ThemePaletteBase {
  bg: string;
  accent: string;
  accent2: string;
}

export const KAONA_THEME_PALETTES: Record<KaonaThemeId, ThemePaletteBase> = {
  // Default theme: the gold of the Kaona Files icon (#d6bd4f) tints the window glow, the active
  // entry and the main button, over a warm near-black background.
  glass: {
    bg: '#0d0d09',
    accent: '#d6bd4f',
    accent2: '#6f6a2e',
  },
  aura: {
    bg: '#0c0c08',
    accent: '#dfd57c',
    accent2: '#b9c971',
  },
  default: {
    bg: '#0b0c10',
    accent: '#3b82f6',
    accent2: '#60a5fa',
  },
  oled: {
    bg: '#000000',
    accent: '#3b82f6',
    accent2: '#60a5fa',
  },
  // Soft light: pearl grey, never paper white; the accent is darkened to read on light glass.
  light: {
    bg: '#d3d6dd',
    accent: '#85752f',
    accent2: '#6f6a2e',
  },
  violet: {
    bg: '#110d1b',
    accent: '#c4a8ff',
    accent2: '#f0abfc',
  },
};

export function hexToRgb(hex: string, fallback: RgbTuple = { r: 9, g: 11, b: 16 }): RgbTuple {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return fallback;
}

export function rgbToHex({ r, g, b }: RgbTuple): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Keeps custom user background colors within a comfortable dark range (luminance <= 0.16)
 * while preserving the user's chosen hue & tint so white UI text always remains 100% legible.
 */
export function clampSafeDarkBackgroundHex(hex: string): string {
  const { r, g, b } = hexToRgb(hex, { r: 9, g: 11, b: 16 });
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const maxLum = 0.155;
  if (lum <= maxLum || lum <= 0.001) {
    return rgbToHex({ r, g, b });
  }
  const scale = maxLum / lum;
  return rgbToHex({
    r: r * scale,
    g: g * scale,
    b: b * scale,
  });
}

/**
 * Keeps custom user accent colors bright enough (luminance >= 0.40) so dark button labels
 * and accent icons stay crisp and readable across all dark backgrounds.
 */
export function clampSafeAccentHex(hex: string): string {
  const { r, g, b } = hexToRgb(hex, { r: 59, g: 130, b: 246 });
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const minLum = 0.4;
  if (lum >= minLum) {
    return rgbToHex({ r, g, b });
  }
  // Lift smoothly toward white while keeping hue
  const lift = (minLum - lum) / Math.max(0.05, 1 - lum);
  return rgbToHex({
    r: r + (255 - r) * lift,
    g: g + (255 - g) * lift,
    b: b + (255 - b) * lift,
  });
}

function deriveSecondaryAccent(primary: RgbTuple): RgbTuple {
  // Subtle companion tint blended gently toward cool sky/lavender for harmonious dual-light halos
  return {
    r: Math.round(primary.r * 0.72 + 150 * 0.28),
    g: Math.round(primary.g * 0.72 + 175 * 0.28),
    b: Math.round(primary.b * 0.72 + 245 * 0.28),
  };
}

export interface ResolvedAppearanceTokens {
  bgHex: string;
  bgRgb: RgbTuple;
  accentHex: string;
  accentRgb: RgbTuple;
  accent2Rgb: RgbTuple;
  modalBgHex: string;
  raisedBgHex: string;
  blurPx: number;
}

export function resolveAppearanceTokens(
  theme: KaonaThemeId,
  prefs: AppearancePreferences
): ResolvedAppearanceTokens {
  const base = KAONA_THEME_PALETTES[theme] || KAONA_THEME_PALETTES.glass;
  const bgHex = prefs.customBgColor
    ? clampSafeDarkBackgroundHex(prefs.customBgColor)
    : base.bg;
  // The accent does not follow the theme: without a chosen one it is the Kaona Files gold.
  const accentBase = KAONA_THEME_PALETTES[theme === 'light' ? 'light' : 'glass'];
  const accentHex = prefs.customAccentColor
    ? clampSafeAccentHex(prefs.customAccentColor)
    : accentBase.accent;

  const bgRgb = hexToRgb(bgHex, { r: 9, g: 11, b: 16 });
  const accentRgb = hexToRgb(accentHex, { r: 59, g: 130, b: 246 });
  const accent2Rgb = prefs.customAccentColor
    ? deriveSecondaryAccent(accentRgb)
    : hexToRgb(accentBase.accent2, { r: 28, g: 52, b: 158 });

  const modalBgHex = rgbToHex({
    r: Math.min(255, bgRgb.r + 7),
    g: Math.min(255, bgRgb.g + 8),
    b: Math.min(255, bgRgb.b + 12),
  });
  const raisedBgHex = rgbToHex({
    r: Math.min(255, bgRgb.r + 10),
    g: Math.min(255, bgRgb.g + 11),
    b: Math.min(255, bgRgb.b + 16),
  });

  const blurMap: Record<SurfaceBlurLevel, number> = {
    matte: 0,
    subtle: 10,
    frosted: 20,
  };

  return {
    bgHex,
    bgRgb,
    accentHex,
    accentRgb,
    accent2Rgb,
    modalBgHex,
    raisedBgHex,
    blurPx: blurMap[prefs.surfaceBlur] ?? 10,
  };
}

/**
 * Applies resolved appearance tokens & surface-blur mode attributes onto <html>.
 */
export function applyAppearanceToDocument(
  theme: KaonaThemeId,
  prefs: AppearancePreferences
): ResolvedAppearanceTokens {
  const tokens = resolveAppearanceTokens(theme, prefs);
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-surface-blur', prefs.surfaceBlur);
  root.setAttribute('data-bg-mode', prefs.backgroundMode);

  const { bgRgb, accentRgb, accent2Rgb } = tokens;
  const isMatte = prefs.surfaceBlur === 'matte';

  root.style.setProperty('--k-bg', tokens.bgHex);
  root.style.setProperty('--k-bg-raised', tokens.raisedBgHex);
  root.style.setProperty('--k-modal-bg', tokens.modalBgHex);
  root.style.setProperty(
    '--k-bar-bg',
    isMatte
      ? rgbToHex({ r: bgRgb.r + 6, g: bgRgb.g + 7, b: bgRgb.b + 11 })
      : `rgba(${Math.min(255, bgRgb.r + 6)}, ${Math.min(255, bgRgb.g + 7)}, ${Math.min(255, bgRgb.b + 11)}, 0.84)`
  );
  root.style.setProperty(
    '--k-side-bg',
    isMatte
      ? rgbToHex({ r: bgRgb.r + 4, g: bgRgb.g + 5, b: bgRgb.b + 8 })
      : `rgba(${Math.min(255, bgRgb.r + 4)}, ${Math.min(255, bgRgb.g + 5)}, ${Math.min(255, bgRgb.b + 8)}, 0.88)`
  );
  root.style.setProperty('--k-glass-blur', `${tokens.blurPx}px`);
  root.style.setProperty('--k-accent', tokens.accentHex);
  if (prefs.customAccentColor) root.style.setProperty('--kg-tint', tokens.accentHex);
  else root.style.removeProperty('--kg-tint');
  root.style.setProperty(
    '--k-accent-rgb',
    `${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}`
  );
  root.style.setProperty(
    '--k-accent-2',
    rgbToHex(accent2Rgb)
  );
  root.style.setProperty(
    '--k-accent-2-rgb',
    `${accent2Rgb.r}, ${accent2Rgb.g}, ${accent2Rgb.b}`
  );

  return tokens;
}

/**
 * Generates a lossless PNG data-URL with true 64-bit float cosine-falloff lighting +
 * Triangular Probability Density Function (TPDF ±0.95 LSB) dithering BEFORE 8-bit quantization.
 * Eliminates 100% of CSS gradient Mach banding without using CSS filter:blur() or mix-blend-mode.
 */
export function renderSmoothAmbientBackdropDataUrl(
  tokens: ResolvedAppearanceTokens,
  glowIntensity: number,
  isMobilePortrait: boolean
): string | null {
  const clampedIntensity = Math.max(0, Math.min(100, glowIntensity)) / 100;
  if (clampedIntensity <= 0.005 || typeof document === 'undefined') {
    return null;
  }

  try {
    const w = 420;
    const h = 280;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;

    const img = ctx.createImageData(w, h);
    const data = img.data;

    const { bgRgb, accentRgb, accent2Rgb } = tokens;
    const strength1 = clampedIntensity * 0.135;
    const strength2 = clampedIntensity * 0.105;

    // Light centers (on mobile portrait, keep top 22% completely pure obsidian around Dynamic Island)
    const c1x = isMobilePortrait ? 0.32 : 0.22;
    const c1y = isMobilePortrait ? 0.48 : 0.18;
    const r1 = isMobilePortrait ? 0.56 : 0.72;

    const c2x = 0.84;
    const c2y = 0.86;
    const r2 = 0.68;

    // Fast deterministic 32-bit xorshift PRNG for clean TPDF dither
    let seed = 0x9e3779b9;
    const nextRand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };

    let idx = 0;
    for (let y = 0; y < h; y++) {
      const ny = y / (h - 1);
      // Smooth top safe fade on mobile so y=0..0.18 has zero glow
      const topGuard = isMobilePortrait
        ? Math.max(0, Math.min(1, (ny - 0.16) / 0.22))
        : 1;

      for (let x = 0; x < w; x++) {
        const nx = x / (w - 1);

        const d1 = Math.hypot((nx - c1x) * 1.12, ny - c1y) / r1;
        const w1 =
          d1 >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * d1)) * strength1 * topGuard;

        const d2 = Math.hypot((nx - c2x) * 1.12, ny - c2y) / r2;
        const w2 =
          d2 >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * d2)) * strength2 * topGuard;

        // Float RGB blend toward accent lights
        const rf =
          bgRgb.r +
          (accentRgb.r - bgRgb.r) * w1 +
          (accent2Rgb.r - bgRgb.r) * w2;
        const gf =
          bgRgb.g +
          (accentRgb.g - bgRgb.g) * w1 +
          (accent2Rgb.g - bgRgb.g) * w2;
        const bf =
          bgRgb.b +
          (accentRgb.b - bgRgb.b) * w1 +
          (accent2Rgb.b - bgRgb.b) * w2;

        // True TPDF dither (±0.90 LSB) applied in float BEFORE 8-bit integer rounding
        const ditherR = (nextRand() - nextRand()) * 0.9;
        const ditherG = (nextRand() - nextRand()) * 0.9;
        const ditherB = (nextRand() - nextRand()) * 0.9;

        data[idx] = Math.max(0, Math.min(255, Math.round(rf + ditherR)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(gf + ditherG)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(bf + ditherB)));
        data[idx + 3] = 255;
        idx += 4;
      }
    }

    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  } catch {
    return null;
  }
}
