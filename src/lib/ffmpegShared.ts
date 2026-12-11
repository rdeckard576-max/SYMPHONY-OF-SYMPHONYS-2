import { FFmpeg } from '@ffmpeg/ffmpeg';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;
let jobChain: Promise<void> = Promise.resolve();
let activeJobId = 0;

export function getNextFFmpegJobId(): number {
  activeJobId += 1;
  return activeJobId;
}

export function getCurrentFFmpegJobId(): number {
  return activeJobId;
}

export function hasActiveFFmpegWorkerLoadingOrRunning(): boolean {
  return ffmpegLoadPromise !== null && !ffmpegInstance?.loaded;
}

export function terminateSharedFFmpegWorker(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // Ignore worker termination error
    }
    ffmpegInstance = null;
  }
  ffmpegLoadPromise = null;
}

export function abortSharedFFmpegJob(): void {
  activeJobId += 1;
  terminateSharedFFmpegWorker();
}

async function toSameOriginBlobUrl(url: string, mimeType: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch FFmpeg asset (${res.status}): ${url}`);
  }
  const buf = await res.arrayBuffer();
  return URL.createObjectURL(new Blob([buf], { type: mimeType }));
}

export async function getSharedLoadedFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) return ffmpegInstance;
  if (ffmpegLoadPromise) return ffmpegLoadPromise;

  ffmpegLoadPromise = (async () => {
    const instance = new FFmpeg();
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const hasHttpOrigin = /^https?:/i.test(origin) && origin !== 'null';
    let useLocalAssets = false;

    if (hasHttpOrigin) {
      try {
        const probe = await fetch(`${origin}/ffmpeg/ffmpeg-core.js`, { method: 'HEAD' });
        const ct = probe.headers.get('content-type') || '';
        useLocalAssets = probe.ok && !ct.includes('text/html');
      } catch {
        useLocalAssets = false;
      }
    }

    if (useLocalAssets) {
      const base = `${origin}/ffmpeg`;
      await instance.load({
        classWorkerURL: `${base}/worker.js`,
        coreURL: `${base}/ffmpeg-core.js`,
        wasmURL: `${base}/ffmpeg-core.wasm`,
      });
    } else {
      const [classWorkerURL, coreURL, wasmURL] = await Promise.all([
        toSameOriginBlobUrl(
          'https://unpkg.com/@ffmpeg/ffmpeg@0.12.15/dist/esm/worker.js',
          'text/javascript'
        ),
        toSameOriginBlobUrl(
          'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm/ffmpeg-core.js',
          'text/javascript'
        ),
        toSameOriginBlobUrl(
          'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm/ffmpeg-core.wasm',
          'application/wasm'
        ),
      ]);
      await instance.load({ classWorkerURL, coreURL, wasmURL });
    }

    ffmpegInstance = instance;
    return instance;
  })();

  try {
    return await ffmpegLoadPromise;
  } catch (err) {
    ffmpegLoadPromise = null;
    ffmpegInstance = null;
    throw err;
  }
}

export function enqueueSharedFFmpegJob<T>(fn: () => Promise<T>): Promise<T> {
  const next = jobChain.then(fn, fn);
  jobChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}
