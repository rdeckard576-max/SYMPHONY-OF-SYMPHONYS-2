import type { ArtworkPalette, WallpaperItem, WallpaperPalette } from '../types';

export const DEFAULT_ARTWORK_PALETTE: ArtworkPalette = {
  bg: '#16161b',
  bgSecondary: '#0d0d11',
  miniBg: '#23232b',
  isLight: false,
  text: '#ffffff',
  mutedText: 'rgba(255, 255, 255, 0.72)',
  subtleBorder: 'rgba(255, 255, 255, 0.14)',
  trackBg: 'rgba(255, 255, 255, 0.2)',
  trackFill: '#ffffff',
  pillBg: 'rgba(255, 255, 255, 0.12)',
};

export const DEFAULT_PLAYER_THEME: WallpaperPalette = {
  ...DEFAULT_ARTWORK_PALETTE,
  headerBg: '#121216',
  navBg: 'rgba(9, 9, 11, 0.95)',
  accent: '#f97316',
  accentLight: '#fb923c',
  accentGradientFrom: '#f97316',
  accentGradientTo: '#f59e0b',
  accentContrastText: '#09090b',
  accentSoftBg: 'rgba(245, 158, 11, 0.15)',
  accentRowBg: 'rgba(245, 158, 11, 0.16)',
  accentBorder: 'rgba(245, 158, 11, 0.42)',
};

const paletteCache = new Map<string, ArtworkPalette>();
const wallpaperPaletteCache = new Map<string, WallpaperPalette>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToRgba(r: number, g: number, b: number, alpha: number): string {
  return `rgba(${clamp(Math.round(r), 0, 255)}, ${clamp(Math.round(g), 0, 255)}, ${clamp(Math.round(b), 0, 255)}, ${clamp(alpha, 0, 1).toFixed(2)})`;
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 0.5) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, hn + 1 / 3) * 255, hue2rgb(p, q, hn) * 255, hue2rgb(p, q, hn - 1 / 3) * 255];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const v = clamp(c / 255, 0, 1);
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function buildPaletteFromRgb(r: number, g: number, b: number): ArtworkPalette {
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  let base: [number, number, number] = [r, g, b];
  if (lum > 0.88) base = mixRgb(base, [205, 218, 228], 0.35);
  else if (lum < 0.12) base = mixRgb(base, [32, 34, 42], 0.45);
  const isLight = (0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2]) / 255 > 0.56;
  const secondary = isLight ? mixRgb(base, [255, 255, 255], 0.14) : mixRgb(base, [0, 0, 0], 0.24);
  const mini = isLight ? mixRgb(base, [235, 242, 248], 0.12) : mixRgb(base, [18, 18, 24], 0.16);
  return {
    bg: rgbToHex(base[0], base[1], base[2]),
    bgSecondary: rgbToHex(secondary[0], secondary[1], secondary[2]),
    miniBg: rgbToHex(mini[0], mini[1], mini[2]),
    isLight,
    text: isLight ? '#121318' : '#ffffff',
    mutedText: isLight ? 'rgba(18, 19, 24, 0.7)' : 'rgba(255, 255, 255, 0.74)',
    subtleBorder: isLight ? 'rgba(18, 19, 24, 0.14)' : 'rgba(255, 255, 255, 0.16)',
    trackBg: isLight ? 'rgba(18, 19, 24, 0.18)' : 'rgba(255, 255, 255, 0.24)',
    trackFill: isLight ? '#121318' : '#ffffff',
    pillBg: isLight ? 'rgba(18, 19, 24, 0.08)' : 'rgba(255, 255, 255, 0.12)',
  };
}

function extractSampleFromPixels(
  data: Uint8ClampedArray,
): { dominant: [number, number, number]; vibrant: [number, number, number]; hasColor: boolean } | null {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let weightSum = 0;
  const NUM_BINS = 12;
  const bins = Array.from({ length: NUM_BINS }, () => ({ r: 0, g: 0, b: 0, w: 0 }));

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (data[i + 3] < 128) continue;
    const [h, sat, lum] = rgbToHsl(r, g, b);
    let w = 1 + sat * 1.8;
    if (lum < 0.07 || lum > 0.94) w *= 0.35;
    sumR += r * w;
    sumG += g * w;
    sumB += b * w;
    weightSum += w;
    if (sat >= 0.14 && lum >= 0.08 && lum <= 0.92) {
      const binIdx = Math.floor((h % 360) / (360 / NUM_BINS));
      const vw = (sat * sat * 2.5 + sat) * (1 - Math.abs(lum - 0.52) * 0.8);
      bins[binIdx].r += r * vw;
      bins[binIdx].g += g * vw;
      bins[binIdx].b += b * vw;
      bins[binIdx].w += vw;
    }
  }

  if (weightSum <= 0) return null;
  const dominant: [number, number, number] = [sumR / weightSum, sumG / weightSum, sumB / weightSum];
  let bestBin = bins[0];
  for (const bin of bins) if (bin.w > bestBin.w) bestBin = bin;
  if (bestBin.w > 0) {
    return {
      dominant,
      vibrant: [bestBin.r / bestBin.w, bestBin.g / bestBin.w, bestBin.b / bestBin.w],
      hasColor: true,
    };
  }
  return { dominant, vibrant: dominant, hasColor: false };
}

function buildWallpaperPaletteFromSample(
  dominant: [number, number, number],
  vibrant: [number, number, number],
  hasColor: boolean,
): WallpaperPalette {
  const [vh, vs, vl] = rgbToHsl(vibrant[0], vibrant[1], vibrant[2]);
  const sat = hasColor ? clamp(Math.max(vs, 0.58), 0.48, 0.92) : 0.18;
  const hue = hasColor ? vh : 215;
  const accentRgb = hslToRgb(hue, sat, clamp(vl, 0.45, 0.58));
  const gradFromRgb = hslToRgb(hue - 10, sat, clamp(vl - 0.04, 0.42, 0.55));
  const gradToRgb = hslToRgb(hue + 14, clamp(sat + 0.05, 0, 1), clamp(vl + 0.06, 0.5, 0.64));
  const accentLightRgb = hslToRgb(hue, clamp(sat + 0.06, 0, 1), clamp(Math.max(vl, 0.68), 0.68, 0.78));
  const surfaceBase = mixRgb(dominant, accentRgb, 0.22);
  const basePalette = buildPaletteFromRgb(surfaceBase[0], surfaceBase[1], surfaceBase[2]);
  const deepSurface = mixRgb(surfaceBase, [10, 10, 14], basePalette.isLight ? 0.55 : 0.35);
  const miniRgb = mixRgb(surfaceBase, [16, 16, 22], basePalette.isLight ? 0.14 : 0.22);
  const accentContrastText =
    relativeLuminance(accentRgb[0], accentRgb[1], accentRgb[2]) > 0.34 ? '#09090b' : '#ffffff';

  return {
    ...basePalette,
    miniBg: rgbToRgba(miniRgb[0], miniRgb[1], miniRgb[2], 0.86),
    headerBg: rgbToRgba(deepSurface[0], deepSurface[1], deepSurface[2], 0.72),
    navBg: rgbToRgba(deepSurface[0], deepSurface[1], deepSurface[2], 0.84),
    accent: rgbToHex(accentRgb[0], accentRgb[1], accentRgb[2]),
    accentLight: rgbToHex(accentLightRgb[0], accentLightRgb[1], accentLightRgb[2]),
    accentGradientFrom: rgbToHex(gradFromRgb[0], gradFromRgb[1], gradFromRgb[2]),
    accentGradientTo: rgbToHex(gradToRgb[0], gradToRgb[1], gradToRgb[2]),
    accentContrastText,
    accentSoftBg: rgbToRgba(accentRgb[0], accentRgb[1], accentRgb[2], 0.2),
    accentRowBg: rgbToRgba(accentRgb[0], accentRgb[1], accentRgb[2], 0.22),
    accentBorder: rgbToRgba(accentLightRgb[0], accentLightRgb[1], accentLightRgb[2], 0.46),
  };
}

export async function extractArtworkPalette(coverUrl?: string): Promise<ArtworkPalette> {
  if (!coverUrl) return DEFAULT_ARTWORK_PALETTE;
  const cached = paletteCache.get(coverUrl);
  if (cached) return cached;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = coverUrl;
    });
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return DEFAULT_ARTWORK_PALETTE;
    ctx.drawImage(img, 0, 0, size, size);
    const sample = extractSampleFromPixels(ctx.getImageData(0, 0, size, size).data);
    if (!sample) return DEFAULT_ARTWORK_PALETTE;
    const palette = buildPaletteFromRgb(sample.dominant[0], sample.dominant[1], sample.dominant[2]);
    paletteCache.set(coverUrl, palette);
    return palette;
  } catch {
    return DEFAULT_ARTWORK_PALETTE;
  }
}

export async function extractWallpaperPalette(wallpaper: WallpaperItem | null | undefined): Promise<WallpaperPalette | null> {
  if (!wallpaper?.blob) return null;
  const cached = wallpaperPaletteCache.get(wallpaper.id);
  if (cached) return cached;
  const objectUrl = URL.createObjectURL(wallpaper.blob);
  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return DEFAULT_PLAYER_THEME;

    if (wallpaper.isVideo) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = objectUrl;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timeout = window.setTimeout(finish, 1400);
        video.onloadeddata = () => {
          if (Number.isFinite(video.duration) && video.duration > 0.25) {
            try {
              video.currentTime = Math.min(0.6, video.duration * 0.2);
              return;
            } catch {
              // fallback
            }
          }
          window.clearTimeout(timeout);
          finish();
        };
        video.onseeked = () => {
          window.clearTimeout(timeout);
          finish();
        };
        video.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error('video decode failed'));
        };
      });
      ctx.drawImage(video, 0, 0, size, size);
    } else {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objectUrl;
      });
      ctx.drawImage(img, 0, 0, size, size);
    }

    const sample = extractSampleFromPixels(ctx.getImageData(0, 0, size, size).data);
    if (!sample) return DEFAULT_PLAYER_THEME;
    const palette = buildWallpaperPaletteFromSample(sample.dominant, sample.vibrant, sample.hasColor);
    wallpaperPaletteCache.set(wallpaper.id, palette);
    return palette;
  } catch {
    return DEFAULT_PLAYER_THEME;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
