import { FFFSType } from '@ffmpeg/ffmpeg';
import type { FileEntry } from '../types';
import {
  abortSharedFFmpegJob,
  enqueueSharedFFmpegJob,
  getCurrentFFmpegJobId,
  getNextFFmpegJobId,
  getSharedLoadedFFmpeg,
  hasActiveFFmpegWorkerLoadingOrRunning,
  terminateSharedFFmpegWorker,
} from './ffmpegShared';
import { getExtension, resolveEntryFile } from './fileSystem';

export interface UniversalVideoProgress {
  stage: 'probing' | 'remuxing' | 'decoding';
  codecLabel: string;
  progress: number;
}

export interface UniversalVideoResult {
  blob: Blob;
  codecRaw: string;
  codecLabel: string;
  audioCodecRaw: string;
  durationSec: number;
  width: number;
  height: number;
  mode: 'remux' | 'transcode';
}

export const UNIVERSAL_CODEC_FAMILIES = [
  {
    title: 'Modern & High-Efficiency',
    codecs: ['H.264 (MPEG-4 AVC)', 'H.265 (HEVC)', 'AV1', 'VP8', 'VP9'],
  },
  {
    title: 'Standard & Web',
    codecs: ['MPEG-1', 'MPEG-2', 'MPEG-4 ASP', 'DivX (1/2/3/4/5/6)', 'XviD', 'Theora'],
  },
  {
    title: 'Windows & Apple',
    codecs: ['WMV (1/2/3/9)', 'VC-1', 'Sorenson 1/3 (QuickTime)'],
  },
  {
    title: 'Legacy & Professional',
    codecs: [
      'H.261',
      'H.263',
      'DV (Digital Video)',
      'MJPEG',
      'Cinepak',
      'Dirac / VC-2',
      'On2 VP3 / VP5 / VP6',
      'RealVideo (RV10/20/30/40)',
    ],
  },
];

const UNIVERSAL_PREFER_DECODE_EXTS = new Set<string>([
  'wmv', 'asf', 'wm', 'vc1', 'rm', 'rmvb', 'rv', 'rv10', 'rv20', 'rv30', 'rv40',
  'divx', 'xvid', 'mpg', 'mpeg', 'mpe', 'mpv', 'm1v', 'm2v', 'mp2', 'vob', 'dat',
  'mod', 'tod', 'ogv', 'ogm', 'ogx', 'dv', 'dif', 'mjpeg', 'mjpg', 'mjp', 'h261',
  '261', 'h263', '263', 'drc', 'dirac', 'vc2', 'vp3', 'vp5', 'vp6', 'flv', 'f4v',
  'avi', 'ts', 'm2ts', 'mts', 'qt', 'mqv', 'nsv', 'wtv', 'mxf', 'ivf', 'obu',
  'av1', 'h264', '264', 'avc', 'hevc', 'h265', '265',
]);

export function shouldPreferUniversalDecodeFirst(entry: FileEntry): boolean {
  const ext = getExtension(entry.name);
  if (UNIVERSAL_PREFER_DECODE_EXTS.has(ext)) return true;
  if (ext === 'mkv' && /\b(eac3|ac3|dts|truehd|mlp|x265|hevc|h265|10bit)\b/i.test(entry.name)) {
    return true;
  }
  return false;
}

function bytesContainAscii(haystack: Uint8Array, needle: string): boolean {
  const max = haystack.length - needle.length;
  if (max < 0) return false;
  const first = needle.charCodeAt(0);
  for (let i = 0; i <= max; i++) {
    if (haystack[i] !== first) continue;
    let match = true;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

export async function shouldPreferUniversalDecodeFirstAsync(entry: FileEntry): Promise<boolean> {
  if (shouldPreferUniversalDecodeFirst(entry)) return true;
  const ext = getExtension(entry.name);
  if (ext !== 'mkv') return false;
  const file = entry.file ?? (await resolveEntryFile(entry));
  if (!file) return false;
  try {
    const slice = new Uint8Array(await file.slice(0, Math.min(131072, file.size)).arrayBuffer());
    if (
      bytesContainAscii(slice, 'A_EAC3') ||
      bytesContainAscii(slice, 'A_AC3') ||
      bytesContainAscii(slice, 'A_DTS') ||
      bytesContainAscii(slice, 'A_TRUEHD') ||
      bytesContainAscii(slice, 'A_MLP')
    ) {
      return true;
    }
    if (bytesContainAscii(slice, 'V_MPEGH/ISO/HEVC')) {
      const testVid = typeof document !== 'undefined' ? document.createElement('video') : null;
      const canHevc = testVid ? testVid.canPlayType('video/mp4; codecs="hvc1.1.6.L120.90"') : '';
      if (!canHevc) return true;
    }
  } catch {
    return false;
  }
  return false;
}

const DECODED_CACHE_MAX_ENTRIES = 2;
const DECODED_CACHE_MAX_BYTES = 272629760;
const decodedCache = new Map<string, UniversalVideoResult>();

function cacheKeyForEntry(entry: FileEntry, forceTranscode: boolean): string {
  return `${entry.id}:${entry.size}:${entry.lastModified}:${forceTranscode ? 'tx' : 'auto'}`;
}

function putDecodedCache(key: string, result: UniversalVideoResult): void {
  if (result.blob.size > DECODED_CACHE_MAX_BYTES) return;
  decodedCache.delete(key);
  decodedCache.set(key, result);
  let totalBytes = 0;
  for (const val of decodedCache.values()) totalBytes += val.blob.size;
  while (
    (decodedCache.size > DECODED_CACHE_MAX_ENTRIES || totalBytes > DECODED_CACHE_MAX_BYTES) &&
    decodedCache.size > 1
  ) {
    const oldestKey = decodedCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = decodedCache.get(oldestKey);
    if (evicted) totalBytes -= evicted.blob.size;
    decodedCache.delete(oldestKey);
  }
}

export function detectCodecDisplayName(rawCodec: string, rawLine = ''): string {
  const c = rawCodec.toLowerCase().trim();
  const upperLine = rawLine.toUpperCase();
  if (c === 'h264' || c === 'avc' || c === 'libx264') return 'H.264 (AVC)';
  if (c === 'hevc' || c === 'h265') return 'H.265 (HEVC)';
  if (c === 'av1' || c === 'libaom-av1' || c === 'libdav1d') return 'AV1';
  if (c === 'vp8' || c === 'libvpx') return 'VP8';
  if (c === 'vp9' || c === 'libvpx-vp9') return 'VP9';
  if (c === 'mpeg1video') return 'MPEG-1';
  if (c === 'mpeg2video') return 'MPEG-2';
  if (c === 'msmpeg4v1') return 'MS-MPEG4 v1 (DivX 1)';
  if (c === 'msmpeg4v2') return 'MS-MPEG4 v2 (DivX 2)';
  if (c === 'msmpeg4v3' || c === 'msmpeg4') return 'DivX 3 / MS-MPEG4 v3';
  if (c === 'mpeg4') {
    if (upperLine.includes('XVID')) return 'XviD (MPEG-4 ASP)';
    if (upperLine.includes('DIVX') || upperLine.includes('DX50') || upperLine.includes('DX60'))
      return 'DivX 4/5/6 (MPEG-4 ASP)';
    return 'MPEG-4 ASP';
  }
  if (c === 'theora') return 'Theora';
  if (c === 'wmv1') return 'WMV1 (WMV 7)';
  if (c === 'wmv2') return 'WMV2 (WMV 8)';
  if (c === 'wmv3' || c === 'wmv3image') return 'WMV3 (WMV 9)';
  if (c === 'vc1' || c === 'vc1image') return 'VC-1 (Windows Media)';
  if (c === 'svq1') return 'Sorenson Video 1';
  if (c === 'svq3') return 'Sorenson Video 3';
  if (c === 'h261') return 'H.261';
  if (c === 'h263' || c === 'h263p' || c === 'h263i') return 'H.263';
  if (c === 'dvvideo') return 'DV (Digital Video)';
  if (c === 'mjpeg' || c === 'mjpegb' || c === 'ljpeg') return 'MJPEG';
  if (c === 'cinepak') return 'Cinepak';
  if (c === 'dirac') return 'Dirac';
  if (c === 'vc2') return 'Dirac / VC-2';
  if (c === 'vp3') return 'On2 VP3';
  if (c === 'vp5') return 'On2 VP5';
  if (c === 'vp6' || c === 'vp6a' || c === 'vp6f') return 'On2 VP6';
  if (c === 'rv10') return 'RealVideo 1.0 (RV10)';
  if (c === 'rv20') return 'RealVideo G2 (RV20)';
  if (c === 'rv30') return 'RealVideo 8 (RV30)';
  if (c === 'rv40') return 'RealVideo 9/10 (RV40)';
  return c ? c.toUpperCase() : 'Universal Video';
}

function parseHmsToSeconds(hms: string): number {
  const parts = hms.trim().split(':');
  if (parts.length !== 3) return 0;
  const h = parseFloat(parts[0]) || 0;
  const m = parseFloat(parts[1]) || 0;
  const s = parseFloat(parts[2]) || 0;
  return h * 3600 + m * 60 + s;
}

function parseFFmpegProbeLogs(logs: string[]) {
  let durationSec = 0;
  let width = 0;
  let height = 0;
  let videoCodecRaw = '';
  let videoLineRaw = '';
  let audioCodecRaw = '';
  let hasAudio = false;

  for (const line of logs) {
    if (durationSec <= 0) {
      const durMatch = line.match(/Duration:\s*(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/i);
      if (durMatch) durationSec = parseHmsToSeconds(durMatch[1]);
    }
    if (!videoCodecRaw && /Stream\s+#\d+:\d+.*Video:/i.test(line)) {
      videoLineRaw = line;
      const vMatch = line.match(/Video:\s*([a-zA-Z0-9_-]+)/i);
      if (vMatch) videoCodecRaw = vMatch[1].toLowerCase();
      const resMatch = line.match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,[\]]|$)/);
      if (resMatch) {
        width = parseInt(resMatch[1], 10) || 0;
        height = parseInt(resMatch[2], 10) || 0;
      }
    }
    if (!hasAudio && /Stream\s+#\d+:\d+.*Audio:/i.test(line)) {
      hasAudio = true;
      const aMatch = line.match(/Audio:\s*([a-zA-Z0-9_-]+)/i);
      if (aMatch) audioCodecRaw = aMatch[1].toLowerCase();
    }
  }

  return {
    durationSec,
    width,
    height,
    videoCodecRaw,
    videoCodecLabel: detectCodecDisplayName(videoCodecRaw, videoLineRaw),
    audioCodecRaw,
    hasAudio,
  };
}

export function abortActiveUniversalVideoJob(): void {
  abortSharedFFmpegJob();
}

const FAST_REMUX_VIDEO_CODECS = new Set<string>(['h264', 'hevc', 'vp8', 'vp9', 'av1']);
const DIRECT_AUDIO_COPY_CODECS = new Set<string>(['aac', 'mp3', 'mp3float']);

function canUseH264StreamCopyForContainer(videoCodecRaw: string, _entryExt: string): boolean {
  return FAST_REMUX_VIDEO_CODECS.has(videoCodecRaw);
}

export async function prepareUniversalVideoPlayback(
  entry: FileEntry,
  options?: {
    forceTranscode?: boolean;
    signal?: AbortSignal;
    onProgress?: (p: UniversalVideoProgress) => void;
  }
): Promise<UniversalVideoResult> {
  const forceTranscode = Boolean(options?.forceTranscode);
  const cacheKey = cacheKeyForEntry(entry, forceTranscode);
  const cached = decodedCache.get(cacheKey);
  if (cached) {
    options?.onProgress?.({
      stage: cached.mode === 'remux' ? 'remuxing' : 'decoding',
      codecLabel: cached.codecLabel,
      progress: 100,
    });
    return cached;
  }

  const myJobId = getNextFFmpegJobId();
  terminateSharedFFmpegWorker();
  const onAbort = () => {
    if (getCurrentFFmpegJobId() === myJobId) abortActiveUniversalVideoJob();
  };
  options?.signal?.addEventListener('abort', onAbort, { once: true });

  return enqueueSharedFFmpegJob(async () => {
    const sourceFile = entry.file ?? (await resolveEntryFile(entry));
    if (!sourceFile) throw new Error('Could not read video file from storage.');
    if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const ffmpeg = await getSharedLoadedFFmpeg();
    if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    const safeExt = (getExtension(entry.name) || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
    const mountDir = `/in_${myJobId}`;
    const inputName = `input.${safeExt}`;
    const inputPath = `${mountDir}/${inputName}`;
    const outPath = `/out_${myJobId}.mp4`;
    const logs: string[] = [];
    let currentCodecLabel = 'Universal Video';
    let probedDuration = 0;
    let probedAudioRaw = '';

    const handleLog = ({ message }: { message: string }) => {
      logs.push(message);
      if (probedDuration > 0) {
        const tm = message.match(/time=(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
        if (tm) {
          const cur = parseHmsToSeconds(tm[1]);
          const pct = Math.min(98, Math.max(1, Math.round((cur / probedDuration) * 100)));
          options?.onProgress?.({
            stage: 'decoding',
            codecLabel: currentCodecLabel,
            progress: pct,
          });
        }
      }
    };

    const handleProgress = ({ progress }: { progress: number }) => {
      if (Number.isFinite(progress) && progress > 0 && progress <= 1.02) {
        const pct = Math.min(99, Math.max(1, Math.round(progress * 100)));
        options?.onProgress?.({
          stage: 'decoding',
          codecLabel: currentCodecLabel,
          progress: pct,
        });
      }
    };

    ffmpeg.on('log', handleLog);
    ffmpeg.on('progress', handleProgress);

    try {
      await ffmpeg.createDir(mountDir).catch(() => {});
      await ffmpeg.mount(
        FFFSType.WORKERFS,
        { blobs: [{ name: inputName, data: sourceFile }] },
        mountDir
      );

      options?.onProgress?.({
        stage: 'probing',
        codecLabel: 'Inspecting Stream',
        progress: 5,
      });

      await ffmpeg.exec(['-hide_banner', '-i', inputPath]);
      if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
        throw new DOMException('Cancelled', 'AbortError');
      }

      const probed = parseFFmpegProbeLogs(logs);
      currentCodecLabel = probed.videoCodecLabel;
      probedDuration = probed.durationSec;
      probedAudioRaw = probed.audioCodecRaw;
      if (!probed.videoCodecRaw) {
        throw new Error('No decodable video stream found inside this file.');
      }

      let usedMode: 'remux' | 'transcode' = 'transcode';
      let exitCode = -1;

      if (!forceTranscode && canUseH264StreamCopyForContainer(probed.videoCodecRaw, safeExt)) {
        options?.onProgress?.({
          stage: 'remuxing',
          codecLabel: currentCodecLabel,
          progress: 20,
        });
        const remuxArgs = [
          '-hide_banner',
          '-fflags',
          '+genpts',
          '-i',
          inputPath,
          '-map',
          '0:v:0',
        ];
        if (probed.hasAudio) remuxArgs.push('-map', '0:a:0?');
        else remuxArgs.push('-an');
        remuxArgs.push('-sn', '-dn', '-map_chapters', '-1', '-c:v', 'copy');
        if (probed.videoCodecRaw === 'hevc') remuxArgs.push('-tag:v', 'hvc1');
        if (probed.hasAudio) {
          if (DIRECT_AUDIO_COPY_CODECS.has(probed.audioCodecRaw)) {
            remuxArgs.push('-c:a', 'copy');
          } else {
            remuxArgs.push('-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k');
          }
        }
        remuxArgs.push('-avoid_negative_ts', 'make_zero', '-max_muxing_queue_size', '2048', outPath);
        exitCode = await ffmpeg.exec(remuxArgs);
        if (exitCode === 0) usedMode = 'remux';
        else await ffmpeg.deleteFile(outPath).catch(() => {});
      }

      if (exitCode !== 0 && !forceTranscode && sourceFile.size > 367001600) {
        const sizeMb = Math.round(sourceFile.size / 1048576);
        const audioNote = probedAudioRaw ? ` + ${probedAudioRaw.toUpperCase()} audio` : '';
        throw new Error(
          `Fast remux could not convert this ${sizeMb} MB ${currentCodecLabel}${audioNote} file inside browser memory.`
        );
      }

      if (exitCode !== 0) {
        usedMode = 'transcode';
        options?.onProgress?.({
          stage: 'decoding',
          codecLabel: currentCodecLabel,
          progress: 8,
        });
        const cap720p = probed.width > 1280 && sourceFile.size > 157286400;
        const vfScale = cap720p
          ? 'scale=1280:-2,format=yuv420p'
          : probed.width > 1920
            ? 'scale=1920:-2,format=yuv420p'
            : 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p';
        const baseArgs = [
          '-hide_banner',
          '-fflags',
          '+genpts',
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-sn',
          '-dn',
          '-map_chapters',
          '-1',
          '-vf',
          vfScale,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'zerolatency',
          '-crf',
          cap720p ? '24' : '22',
          '-pix_fmt',
          'yuv420p',
          '-max_muxing_queue_size',
          '2048',
        ];
        const argsWithAudio = probed.hasAudio
          ? [
              ...baseArgs,
              '-map',
              '0:a:0?',
              '-c:a',
              'aac',
              '-ac',
              '2',
              '-ar',
              '48000',
              '-b:a',
              '160k',
              outPath,
            ]
          : [...baseArgs, '-an', outPath];

        exitCode = await ffmpeg.exec(argsWithAudio);
        if (exitCode !== 0 && probed.hasAudio) {
          await ffmpeg.deleteFile(outPath).catch(() => {});
          exitCode = await ffmpeg.exec([...baseArgs, '-an', outPath]);
        }
      }

      if (options?.signal?.aborted || getCurrentFFmpegJobId() !== myJobId) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      if (exitCode !== 0) {
        throw new Error(
          `Could not decode ${currentCodecLabel}${probedAudioRaw ? ` + ${probedAudioRaw.toUpperCase()}` : ''} stream cleanly.`
        );
      }

      const outData = await ffmpeg.readFile(outPath);
      await ffmpeg.deleteFile(outPath).catch(() => {});
      if (!(outData instanceof Uint8Array) || outData.byteLength < 64) {
        throw new Error('Decoded output stream was empty.');
      }
      const safeBuffer =
        outData.buffer instanceof ArrayBuffer &&
        outData.byteOffset === 0 &&
        outData.byteLength === outData.buffer.byteLength
          ? outData.buffer
          : outData.slice().buffer;

      const result: UniversalVideoResult = {
        blob: new Blob([safeBuffer], { type: 'video/mp4' }),
        codecRaw: probed.videoCodecRaw,
        codecLabel: currentCodecLabel,
        audioCodecRaw: probed.audioCodecRaw,
        durationSec: probed.durationSec,
        width: probed.width,
        height: probed.height,
        mode: usedMode,
      };
      putDecodedCache(cacheKey, result);
      options?.onProgress?.({
        stage: usedMode === 'remux' ? 'remuxing' : 'decoding',
        codecLabel: currentCodecLabel,
        progress: 100,
      });
      return result;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      const rawMsg = err instanceof Error ? err.message : String(err || '');
      if (
        /memory|allocation|oom|out of bounds|enlarge|rangeerror/i.test(rawMsg) &&
        sourceFile.size > 209715200
      ) {
        const sizeMb = Math.round(sourceFile.size / 1048576);
        throw new Error(
          `Not enough browser/WebAssembly memory to process this ${sizeMb} MB ${currentCodecLabel}${probedAudioRaw ? ` (${probedAudioRaw.toUpperCase()})` : ''} video on this device.`
        );
      }
      throw err instanceof Error ? err : new Error(rawMsg || 'Video decode failed.');
    } finally {
      ffmpeg.off('log', handleLog);
      ffmpeg.off('progress', handleProgress);
      options?.signal?.removeEventListener('abort', onAbort);
      await ffmpeg.deleteFile(outPath).catch(() => {});
      await ffmpeg.unmount(mountDir).catch(() => {});
      await ffmpeg.deleteDir(mountDir).catch(() => {});
    }
  });
}

export async function extractFallbackVideoMetaAndPoster(entry: FileEntry): Promise<{
  duration: number;
  videoWidth: number;
  videoHeight: number;
  coverBlob?: Blob;
} | null> {
  if (hasActiveFFmpegWorkerLoadingOrRunning()) return null;
  return enqueueSharedFFmpegJob(async () => {
    const jobStamp = Date.now() + Math.floor(Math.random() * 1000);
    const sourceFile = entry.file ?? (await resolveEntryFile(entry));
    if (!sourceFile) return null;

    let ffmpeg;
    try {
      ffmpeg = await getSharedLoadedFFmpeg();
    } catch {
      return null;
    }

    const safeExt = (getExtension(entry.name) || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
    const mountDir = `/thumb_in_${jobStamp}`;
    const inputName = `input.${safeExt}`;
    const inputPath = `${mountDir}/${inputName}`;
    const thumbPath = `/thumb_${jobStamp}.jpg`;
    const logs: string[] = [];
    const handleLog = ({ message }: { message: string }) => {
      logs.push(message);
    };
    ffmpeg.on('log', handleLog);

    try {
      await ffmpeg.createDir(mountDir).catch(() => {});
      await ffmpeg.mount(
        FFFSType.WORKERFS,
        { blobs: [{ name: inputName, data: sourceFile }] },
        mountDir
      );
      await ffmpeg.exec(['-hide_banner', '-i', inputPath]);
      const probed = parseFFmpegProbeLogs(logs);
      const seekSec =
        probed.durationSec > 1.2 ? Math.min(1.5, probed.durationSec * 0.2).toFixed(2) : '0';
      let code = await ffmpeg.exec([
        '-hide_banner',
        '-ss',
        seekSec,
        '-i',
        inputPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=min(1080\\,iw):-2',
        '-q:v',
        '3',
        thumbPath,
      ]);
      if (code !== 0 && seekSec !== '0') {
        code = await ffmpeg.exec([
          '-hide_banner',
          '-i',
          inputPath,
          '-frames:v',
          '1',
          '-vf',
          'scale=min(1080\\,iw):-2',
          '-q:v',
          '3',
          thumbPath,
        ]);
      }

      let coverBlob: Blob | undefined;
      if (code === 0) {
        const data = await ffmpeg.readFile(thumbPath).catch(() => null);
        if (data instanceof Uint8Array && data.byteLength > 32) {
          const copy = new Uint8Array(data.byteLength);
          copy.set(data);
          coverBlob = new Blob([copy.buffer], { type: 'image/jpeg' });
        }
      }
      if (probed.durationSec <= 0 && probed.width <= 0 && !coverBlob) return null;
      return {
        duration: probed.durationSec,
        videoWidth: probed.width,
        videoHeight: probed.height,
        coverBlob,
      };
    } catch {
      return null;
    } finally {
      ffmpeg.off('log', handleLog);
      await ffmpeg.deleteFile(thumbPath).catch(() => {});
      await ffmpeg.unmount(mountDir).catch(() => {});
      await ffmpeg.deleteDir(mountDir).catch(() => {});
    }
  });
}
