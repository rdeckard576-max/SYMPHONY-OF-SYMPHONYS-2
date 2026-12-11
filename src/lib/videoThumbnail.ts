import type { FileEntry } from '../types';
import { resolveEntryFile } from './fileSystem';
import {
  extractFallbackVideoMetaAndPoster,
  shouldPreferUniversalDecodeFirst,
} from './universalVideoEngine';

export interface VideoThumbnailMeta {
  duration: number;
  videoWidth: number;
  videoHeight: number;
  coverBlob?: Blob;
}

export async function extractVideoThumbnailAndMeta(
  entry: FileEntry
): Promise<VideoThumbnailMeta | null> {
  if (shouldPreferUniversalDecodeFirst(entry) && entry.size > 0 && entry.size <= 314572800) {
    const universal = await extractFallbackVideoMetaAndPoster(entry);
    if (universal) return universal;
  }

  let srcUrl = entry.nativeUrl || '';
  let needsRevoke = false;
  if (!srcUrl) {
    const file = entry.file ?? (await resolveEntryFile(entry));
    if (!file) return null;
    srcUrl = URL.createObjectURL(file);
    needsRevoke = true;
  }

  const nativeMeta = await new Promise<VideoThumbnailMeta | null>((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    let duration = 0;
    let videoWidth = 0;
    let videoHeight = 0;
    let metaTimer: ReturnType<typeof setTimeout> | null = null;
    let frameTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (metaTimer) clearTimeout(metaTimer);
      if (frameTimer) clearTimeout(frameTimer);
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      if (needsRevoke && srcUrl) URL.revokeObjectURL(srcUrl);
    };

    const finish = (result: VideoThumbnailMeta | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const captureFrame = () => {
      if (settled) return;
      const vw = video.videoWidth || videoWidth;
      const vh = video.videoHeight || videoHeight;
      if (vw > 0 && vh > 0) {
        videoWidth = vw;
        videoHeight = vh;
      }
      if (vw <= 0 || vh <= 0) {
        finish(duration > 0 ? { duration, videoWidth, videoHeight } : null);
        return;
      }
      try {
        const scale = Math.min(1, 1080 / Math.max(vw, vh));
        const cw = Math.max(2, Math.round(vw * scale));
        const ch = Math.max(2, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish({ duration, videoWidth, videoHeight });
          return;
        }
        ctx.drawImage(video, 0, 0, cw, ch);
        canvas.toBlob(
          (blob) => {
            finish({
              duration,
              videoWidth,
              videoHeight,
              coverBlob: blob && blob.size > 0 ? blob : undefined,
            });
          },
          'image/jpeg',
          0.9
        );
      } catch {
        finish({ duration, videoWidth, videoHeight });
      }
    };

    metaTimer = setTimeout(() => {
      if (video.readyState >= 2) captureFrame();
      else finish(duration > 0 ? { duration, videoWidth, videoHeight } : null);
    }, 4500);

    video.onloadedmetadata = () => {
      if (metaTimer) {
        clearTimeout(metaTimer);
        metaTimer = null;
      }
      duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      videoWidth = video.videoWidth || 0;
      videoHeight = video.videoHeight || 0;
      const seekTarget =
        duration > 1.2 ? Math.min(1.5, duration * 0.2) : Math.min(0.25, duration * 0.5);

      frameTimer = setTimeout(() => {
        captureFrame();
      }, 2800);

      video.onseeked = () => {
        if (frameTimer) {
          clearTimeout(frameTimer);
          frameTimer = null;
        }
        captureFrame();
      };

      try {
        if (seekTarget > 0.05) {
          video.currentTime = seekTarget;
        } else if (video.readyState >= 2) {
          if (frameTimer) {
            clearTimeout(frameTimer);
            frameTimer = null;
          }
          captureFrame();
        } else {
          video.onloadeddata = () => {
            if (frameTimer) {
              clearTimeout(frameTimer);
              frameTimer = null;
            }
            captureFrame();
          };
        }
      } catch {
        video.onloadeddata = () => {
          if (frameTimer) {
            clearTimeout(frameTimer);
            frameTimer = null;
          }
          captureFrame();
        };
      }
    };

    video.onerror = () => {
      finish(duration > 0 ? { duration, videoWidth, videoHeight } : null);
    };

    video.src = srcUrl;
  });

  if (nativeMeta && (nativeMeta.coverBlob || (nativeMeta.duration > 0 && nativeMeta.videoWidth > 0))) {
    return nativeMeta;
  }

  if (entry.size > 0 && entry.size <= 314572800) {
    const fallbackMeta = await extractFallbackVideoMetaAndPoster(entry);
    if (fallbackMeta) return fallbackMeta;
  }

  return nativeMeta;
}
