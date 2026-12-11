import type { DecoderChoice } from '../types';
import { Capacitor } from './pwaNoop';

interface MediaNotificationPlugin {
  updateMedia: (opts: {
    title: string;
    artist: string;
    album: string;
    isPlaying: boolean;
    isFavorite: boolean;
    durationMs: number;
    positionMs: number;
    playbackRate: number;
    artworkBase64?: string;
    preferHardwareDecoder: boolean;
    isVideo: boolean;
  }) => Promise<void>;
  configureMediaController?: (opts: {
    preferHardwareDecoder: boolean;
    decoderMode: string;
    isVideo: boolean;
    is4k: boolean;
    videoWidth: number;
    videoHeight: number;
    title: string;
  }) => Promise<{
    controllerConfigured?: boolean;
    preferHardwareDecoder?: boolean;
    decoderMode?: string;
    supports4kHardwareDecoding?: boolean;
    preferred4kDecoder?: string;
    decoders4K?: string[];
  }>;
  updatePosition?: (opts: {
    isPlaying: boolean;
    durationMs: number;
    positionMs: number;
    playbackRate: number;
  }) => Promise<void>;
  setFloatingOverlay?: (opts: { enabled: boolean }) => Promise<void>;
  clearMedia: () => Promise<void>;
  setAudioFocusConfig?: (opts: { level: 1 | 2 | 3 | 4; isPlaying: boolean }) => Promise<void>;
  getSystemVolume?: () => Promise<{ isMuted?: boolean; ratio?: number }>;
  openSystemEqualizer?: () => Promise<{ opened?: boolean }>;
  addListener?: (
    event: string,
    cb: (evt: Record<string, unknown>) => void
  ) => Promise<{ remove: () => void }> | { remove: () => void };
}

function getNativeMediaPlugin(): MediaNotificationPlugin | null {
  if (typeof window === 'undefined') return null;
  if (!Capacitor.isNativePlatform()) return null;
  const plugins = Capacitor.getPlugins();
  return (plugins.MediaNotification as unknown as MediaNotificationPlugin) || null;
}

const cachedArtworkDataUrl = new WeakMap<Blob, string>();
let fallbackArtworkDataUrlCache: string | null = null;
let activeMediaSessionOwner: 'audio' | 'video' = 'audio';
const ownerChangeListeners = new Set<(owner: 'audio' | 'video') => void>();

export function getActiveMediaSessionOwner(): 'audio' | 'video' {
  return activeMediaSessionOwner;
}

export function setActiveMediaSessionOwner(owner: 'audio' | 'video'): void {
  if (activeMediaSessionOwner === owner) return;
  activeMediaSessionOwner = owner;
  for (const listener of ownerChangeListeners) {
    try {
      listener(owner);
    } catch {
      // Ignore listener error
    }
  }
}

export function subscribeMediaSessionOwner(
  listener: (owner: 'audio' | 'video') => void
): () => void {
  ownerChangeListeners.add(listener);
  return () => {
    ownerChangeListeners.delete(listener);
  };
}

export function captureVideoThumbnailDataUrl(videoEl: HTMLVideoElement | null): string | null {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
    return null;
  }
  try {
    const size = 360;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    const scale = Math.max(size / vw, size / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2;
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(videoEl, dx, dy, drawW, drawH);
    return canvas.toDataURL('image/jpeg', 0.86);
  } catch {
    return null;
  }
}

export function getFallbackLockScreenArtworkDataUrl(): string | null {
  if (fallbackArtworkDataUrlCache) return fallbackArtworkDataUrlCache;
  if (typeof document === 'undefined') return null;
  try {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#1f1932');
    grad.addColorStop(0.55, '#111827');
    grad.addColorStop(1, '#09090b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const glow = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.05, size * 0.5, size * 0.5, size * 0.44);
    glow.addColorStop(0, 'rgba(249, 115, 22, 0.28)');
    glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#fde68a';
    ctx.strokeStyle = '#fde68a';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.ellipse(214, 338, 38, 28, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(242, 330);
    ctx.lineTo(242, 162);
    ctx.lineTo(324, 146);
    ctx.lineTo(324, 186);
    ctx.lineTo(242, 202);
    ctx.stroke();

    fallbackArtworkDataUrlCache = canvas.toDataURL('image/png');
    return fallbackArtworkDataUrlCache;
  } catch {
    return null;
  }
}

export function getCachedLockScreenArtworkDataUrl(blob?: Blob | null): string | null {
  if (!blob) return null;
  return cachedArtworkDataUrl.get(blob) || null;
}

export async function blobToLockScreenDataUrl(blob: Blob): Promise<string | null> {
  const existing = cachedArtworkDataUrl.get(blob);
  if (existing) return existing;
  try {
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode cover art'));
        el.src = objUrl;
      });
      const targetSize = 720;
      const canvas = document.createElement('canvas');
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const scale = Math.max(targetSize / img.naturalWidth, targetSize / img.naturalHeight);
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const dx = (targetSize - drawW) / 2;
      const dy = (targetSize - drawH) / 2;
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, targetSize, targetSize);
      ctx.drawImage(img, dx, dy, drawW, drawH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      cachedArtworkDataUrl.set(blob, dataUrl);
      return dataUrl;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

export async function syncAndroidMediaNotification(params: {
  title: string;
  artist: string;
  album: string;
  isPlaying: boolean;
  isFavorite?: boolean;
  durationSec: number;
  positionSec: number;
  playbackRate?: number;
  artworkDataUrl?: string | null;
  isVideo?: boolean;
}): Promise<void> {
  const {
    title,
    artist,
    album,
    isPlaying,
    isFavorite = false,
    durationSec,
    positionSec,
    playbackRate = 1,
    artworkDataUrl,
    isVideo = false,
  } = params;
  const resolvedArtist = artist && artist.trim() ? artist : '<unknown>';
  const resolvedArtwork = artworkDataUrl || getFallbackLockScreenArtworkDataUrl();

  if ('mediaSession' in navigator) {
    const artworkList: MediaImage[] = resolvedArtwork
      ? [
          {
            src: resolvedArtwork,
            sizes: '512x512',
            type: resolvedArtwork.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          },
        ]
      : [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ];
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist: resolvedArtist,
      album: album || 'Fang of Justice',
      artwork: artworkList,
    });
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    if (
      typeof navigator.mediaSession.setPositionState === 'function' &&
      Number.isFinite(durationSec) &&
      durationSec > 0
    ) {
      try {
        navigator.mediaSession.setPositionState({
          duration: durationSec,
          playbackRate: isPlaying ? (playbackRate > 0 ? playbackRate : 1) : 0,
          position: Math.max(0, Math.min(durationSec, Number.isFinite(positionSec) ? positionSec : 0)),
        });
      } catch {
        // Ignore invalid position state
      }
    }
  }

  const nativePlugin = getNativeMediaPlugin();
  if (nativePlugin) {
    try {
      await nativePlugin.updateMedia({
        title,
        artist: resolvedArtist,
        album: album || 'Fang of Justice',
        isPlaying,
        isFavorite,
        durationMs: Math.max(0, Math.round((Number.isFinite(durationSec) ? durationSec : 0) * 1e3)),
        positionMs: Math.max(0, Math.round((Number.isFinite(positionSec) ? positionSec : 0) * 1e3)),
        playbackRate: playbackRate > 0 ? playbackRate : 1,
        artworkBase64: artworkDataUrl || undefined,
        preferHardwareDecoder: true,
        isVideo: Boolean(isVideo),
      });
    } catch {
      // Ignore native notification bridge error
    }
  }
}

export async function configureNativeMediaController(options: {
  preferHardwareDecoder: boolean;
  decoderMode: string;
  isVideo?: boolean;
  is4k?: boolean;
  videoWidth?: number;
  videoHeight?: number;
  title?: string;
}): Promise<{
  controllerConfigured: boolean;
  preferHardwareDecoder: boolean;
  decoderMode: string;
  supports4kHardwareDecoding: boolean;
  preferred4kDecoder: string;
  decoders4K: string[];
}> {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.configureMediaController) {
    return {
      controllerConfigured: false,
      preferHardwareDecoder: options.preferHardwareDecoder,
      decoderMode: options.decoderMode,
      supports4kHardwareDecoding: false,
      preferred4kDecoder: '',
      decoders4K: [],
    };
  }
  try {
    const res = await nativePlugin.configureMediaController({
      preferHardwareDecoder: options.preferHardwareDecoder,
      decoderMode: options.decoderMode,
      isVideo: Boolean(options.isVideo),
      is4k: Boolean(options.is4k),
      videoWidth: options.videoWidth || 0,
      videoHeight: options.videoHeight || 0,
      title: options.title || '',
    });
    const decoders4K = Array.isArray(res?.decoders4K)
      ? res.decoders4K.filter((d): d is string => typeof d === 'string' && d.length > 0)
      : [];
    return {
      controllerConfigured: Boolean(res?.controllerConfigured ?? true),
      preferHardwareDecoder: Boolean(res?.preferHardwareDecoder ?? options.preferHardwareDecoder),
      decoderMode: res?.decoderMode || options.decoderMode,
      supports4kHardwareDecoding: Boolean(res?.supports4kHardwareDecoding),
      preferred4kDecoder:
        typeof res?.preferred4kDecoder === 'string' ? res.preferred4kDecoder : decoders4K[0] || '',
      decoders4K,
    };
  } catch {
    return {
      controllerConfigured: false,
      preferHardwareDecoder: options.preferHardwareDecoder,
      decoderMode: options.decoderMode,
      supports4kHardwareDecoding: false,
      preferred4kDecoder: '',
      decoders4K: [],
    };
  }
}

export function updateAndroidMediaPosition(
  durationSec: number,
  positionSec: number,
  isPlaying: boolean,
  playbackRate = 1
): void {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const safePos =
    safeDur > 0
      ? Math.max(0, Math.min(safeDur, Number.isFinite(positionSec) ? positionSec : 0))
      : Math.max(0, Number.isFinite(positionSec) ? positionSec : 0);

  if ('mediaSession' in navigator && typeof navigator.mediaSession.setPositionState === 'function') {
    if (safeDur > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: safeDur,
          playbackRate: isPlaying ? (playbackRate > 0 ? playbackRate : 1) : 0,
          position: safePos,
        });
      } catch {
        // Ignore position update error
      }
    }
  }

  const nativePlugin = getNativeMediaPlugin();
  if (nativePlugin?.updatePosition) {
    nativePlugin
      .updatePosition({
        isPlaying,
        durationMs: Math.round(safeDur * 1e3),
        positionMs: Math.round(safePos * 1e3),
        playbackRate: playbackRate > 0 ? playbackRate : 1,
      })
      .catch(() => {});
  }
}

export async function setNativeFloatingOverlay(enabled: boolean): Promise<void> {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.setFloatingOverlay) return;
  try {
    await nativePlugin.setFloatingOverlay({ enabled });
  } catch {
    // Ignore overlay toggle failure
  }
}

export async function clearAndroidMediaNotification(): Promise<void> {
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  }
  const nativePlugin = getNativeMediaPlugin();
  if (nativePlugin) {
    try {
      await nativePlugin.clearMedia();
    } catch {
      // Ignore clear error
    }
  }
}

export async function setNativeAudioFocusConfig(
  level: 1 | 2 | 3 | 4,
  isPlaying: boolean
): Promise<void> {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.setAudioFocusConfig) return;
  try {
    await nativePlugin.setAudioFocusConfig({ level, isPlaying });
  } catch {
    // Ignore
  }
}

export async function getNativeSystemVolume(): Promise<{
  available: boolean;
  isMuted: boolean;
  ratio: number;
}> {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.getSystemVolume) return { available: false, isMuted: false, ratio: 1 };
  try {
    const res = await nativePlugin.getSystemVolume();
    return {
      available: true,
      isMuted: Boolean(res?.isMuted),
      ratio: typeof res?.ratio === 'number' ? res.ratio : 1,
    };
  } catch {
    return { available: false, isMuted: false, ratio: 1 };
  }
}

export async function openNativeSystemEqualizer(): Promise<boolean> {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.openSystemEqualizer) return false;
  try {
    const res = await nativePlugin.openSystemEqualizer();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export function subscribeNativeSystemVolume(
  onVolumeChange: (status: { isMuted: boolean; ratio: number }) => void
): () => void {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.addListener) return () => {};
  let handle: { remove: () => void } | null = null;
  let active = true;
  try {
    const maybePromise = nativePlugin.addListener('systemVolume', (evt) => {
      if (!active) return;
      onVolumeChange({
        isMuted: Boolean(evt.isMuted),
        ratio: typeof evt.ratio === 'number' ? evt.ratio : 1,
      });
    });
    Promise.resolve(maybePromise)
      .then((h) => {
        if (!active) h?.remove?.();
        else handle = h || null;
      })
      .catch(() => {});
  } catch {
    // Ignore
  }
  return () => {
    active = false;
    try {
      handle?.remove?.();
    } catch {
      // Ignore
    }
  };
}

export function subscribeNativeMediaActions(handlers: {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onFavorite?: () => void;
  onSeekTo: (sec: number) => void;
  onStop: () => void;
  onFocusPause?: () => void;
  onFocusRegain?: () => void;
  onFocusDuck?: (ducking: boolean) => void;
}): () => void {
  const nativePlugin = getNativeMediaPlugin();
  if (!nativePlugin?.addListener) return () => {};
  let handle: { remove: () => void } | null = null;
  let active = true;
  try {
    const maybePromise = nativePlugin.addListener('mediaAction', (evt) => {
      if (!active) return;
      switch (evt.action) {
        case 'play':
          handlers.onPlay();
          break;
        case 'pause':
          handlers.onPause();
          break;
        case 'previous':
          handlers.onPrev();
          break;
        case 'next':
          handlers.onNext();
          break;
        case 'favorite':
          handlers.onFavorite?.();
          break;
        case 'seekto':
          if (typeof evt.positionMs === 'number') handlers.onSeekTo(evt.positionMs / 1000);
          break;
        case 'stop':
          handlers.onStop();
          break;
        case 'focus_pause':
          handlers.onFocusPause?.();
          break;
        case 'focus_regain':
          handlers.onFocusRegain?.();
          break;
        case 'focus_duck':
          handlers.onFocusDuck?.(true);
          break;
        case 'focus_unduck':
          handlers.onFocusDuck?.(false);
          break;
      }
    });
    Promise.resolve(maybePromise)
      .then((h) => {
        if (!active) h?.remove?.();
        else handle = h || null;
      })
      .catch(() => {});
  } catch {
    // Ignore
  }
  return () => {
    active = false;
    try {
      handle?.remove?.();
    } catch {
      // Ignore
    }
  };
}

export function subscribeNativeScreenState(
  onScreenState: (evt: { screenOn: boolean; idleMs: number }) => void
): () => void {
  const cleanups: Array<() => void> = [];
  let active = true;

  if (typeof window !== 'undefined' && window.symphonyDesktop?.onPowerStateChange) {
    try {
      const unsubDesktop = window.symphonyDesktop.onPowerStateChange((evt) => {
        if (!active) return;
        const screenOn = evt.screenOn !== false;
        const rawIdle = evt.idleMs;
        const idleMs = typeof rawIdle === 'number' && Number.isFinite(rawIdle) ? rawIdle : 0;
        onScreenState({ screenOn, idleMs });
      });
      if (typeof unsubDesktop === 'function') cleanups.push(unsubDesktop);
    } catch {
      // Ignore
    }
  }

  const nativePlugin = getNativeMediaPlugin();
  if (nativePlugin?.addListener) {
    let handle: { remove: () => void } | null = null;
    try {
      const maybePromise = nativePlugin.addListener('screenState', (evt) => {
        if (!active) return;
        const screenOn = evt.screenOn !== false;
        const rawIdle = evt.idleMs;
        const idleMs = typeof rawIdle === 'number' && Number.isFinite(rawIdle) ? rawIdle : 0;
        onScreenState({ screenOn, idleMs });
      });
      Promise.resolve(maybePromise)
        .then((h) => {
          if (!active) h?.remove?.();
          else handle = h || null;
        })
        .catch(() => {});
    } catch {
      // Ignore
    }
    cleanups.push(() => {
      try {
        handle?.remove?.();
      } catch {
        // Ignore
      }
    });
  }

  return () => {
    active = false;
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // Ignore
      }
    }
  };
}
