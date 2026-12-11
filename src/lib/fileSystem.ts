import type { FallbackFileRecord, FileCategory, FileEntry } from '../types';
import { compareFolderPaths, compareNatural } from './sorting';

export const AUDIO_EXTS = new Set<string>([
  'mp3', 'mpga', 'mp2', 'mp1', 'aac', 'adts', 'aacp', 'heaac', 'm4a', 'm4b', 'm4p', 'mp4a', 'aax',
  'ogg', 'oga', 'opus', 'weba', 'mka', 'wma', 'flac', 'fla', 'alac', 'caf',
  'wv', 'wvc', 'ape', 'mac', 'tta', 'wav', 'wave', 'aiff', 'aif', 'aifc',
  'ac3', 'eac3', 'ec3', 'dts', 'dtshd', 'dca', 'mlp', 'thd', 'truehd',
  'amr', '3ga', 'awb', 'spx', 'oma', 'aa3', 'at3', 'omg', 'mpc', 'mp+', 'mpp',
  'ra', 'ram', 'rmj', 'ra3', 'lpc', 'cook', 'sipr', 'rmx',
  'f4a', 'nelly', 'nmf',
  'pcm', 'raw', 'lpcm', 's16le', 's16be', 's24le', 's32le', 'f32le', 'sw', 'sl',
  'ulaw', 'ul', 'mulaw', 'u8', 'alaw', 'al', 'au', 'snd', 'adpcm', 'ima', 'vox', 'adx', 'sf', 'voc',
  'dsf', 'dff', 'dsd',
  'smf', 'mid', 'midi', 'kar', 'rmi', 'mod', 's3m', 'it', 'xm',
  'mptm', 'stm', 'mtm', '669', 'med', 'far', 'ult', 'okt', 'umx', 'itp', 'ptm',
]);

export const AUDIO_FILE_ACCEPT = 'audio/*,' + Array.from(AUDIO_EXTS).map((e) => `.${e}`).join(',');

export const PDF_EXTS = new Set<string>(['pdf']);

export const IMAGE_EXTS = new Set<string>([
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'svg',
]);

export const VIDEO_EXTS = new Set<string>([
  'mp4', 'm4v', 'mkv', 'webm', 'av1', 'obu', 'ivf', 'h264', '264', 'avc',
  'hevc', 'h265', '265', 'mpg', 'mpeg', 'mpe', 'mpv', 'm1v', 'm2v', 'mp2',
  'vob', 'dat', 'mod', 'tod', 'ts', 'm2ts', 'mts', 'avi', 'divx', 'xvid',
  'ogv', 'ogm', 'ogx', 'wmv', 'asf', 'wm', 'vc1', 'mov', 'qt', 'mqv',
  '3gp', '3g2', 'flv', 'f4v', 'h261', '261', 'h263', '263', 'dv', 'dif',
  'mjpeg', 'mjpg', 'mjp', 'drc', 'dirac', 'vc2', 'vp3', 'vp5', 'vp6',
  'rm', 'rmvb', 'rv', 'rv10', 'rv20', 'rv30', 'rv40', 'nsv', 'wtv', 'mxf',
]);

export const VIDEO_FILE_ACCEPT = 'video/*,' + Array.from(VIDEO_EXTS).map((e) => `.${e}`).join(',');

export async function probeAudioDuration(file: File | Blob): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    let settled = false;

    const finish = (val: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };

    const timer = setTimeout(() => finish(0), 6500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

export function categorizeFile(filename: string, mimeType = ''): FileCategory {
  const ext = getExtension(filename);
  if (AUDIO_EXTS.has(ext) || mimeType.startsWith('audio/')) return 'audio';
  if (PDF_EXTS.has(ext) || mimeType === 'application/pdf') return 'pdf';
  if (IMAGE_EXTS.has(ext) || mimeType.startsWith('image/')) return 'image';
  if (VIDEO_EXTS.has(ext) || mimeType.startsWith('video/')) return 'video';
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export function supportsFileSystemObserver(): boolean {
  return typeof window !== 'undefined' && 'FileSystemObserver' in window;
}

export function observeDirectoryHandle(
  rootHandle: FileSystemDirectoryHandle,
  onChange: () => void
): { active: boolean; disconnect: () => void } {
  if (!supportsFileSystemObserver() || !window.FileSystemObserver) {
    return { active: false, disconnect: () => {} };
  }
  try {
    const observer = new window.FileSystemObserver(() => {
      onChange();
    });
    observer.observe(rootHandle, { recursive: true }).catch(() => {});
    return {
      active: true,
      disconnect: () => {
        try {
          observer.disconnect();
        } catch {
          // Ignore disconnect error
        }
      },
    };
  } catch {
    return { active: false, disconnect: () => {} };
  }
}

interface PermissionAwareHandle {
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export async function queryDirectoryPermissionState(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite'
): Promise<PermissionState> {
  const h = handle as unknown as PermissionAwareHandle;
  if (typeof h.queryPermission === 'function') {
    return h.queryPermission({ mode });
  }
  return 'granted';
}

export async function verifyDirectoryPermission(
  handle: FileSystemDirectoryHandle,
  readWrite = true
): Promise<boolean> {
  try {
    const h = handle as unknown as PermissionAwareHandle;
    const mode = readWrite ? 'readwrite' : 'read';
    if (typeof h.queryPermission === 'function' && typeof h.requestPermission === 'function') {
      if ((await h.queryPermission({ mode })) === 'granted') return true;
      if ((await h.requestPermission({ mode })) === 'granted') return true;
      if (readWrite) {
        if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
        if ((await h.requestPermission({ mode: 'read' })) === 'granted') return true;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

type DirectoryWithValues = {
  values(): AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle>;
};

export async function scanDirectoryHandle(rootHandle: FileSystemDirectoryHandle): Promise<{
  entries: FileEntry[];
  folders: string[];
}> {
  const entries: FileEntry[] = [];
  const folderSet = new Set<string>();

  async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<void> {
    const iterableDir = dir as unknown as DirectoryWithValues;
    for await (const handle of iterableDir.values()) {
      if (handle.name.startsWith('.')) continue;
      const rel = prefix ? `${prefix}/${handle.name}` : handle.name;
      if (handle.kind === 'directory') {
        folderSet.add(rel);
        await walk(handle as FileSystemDirectoryHandle, rel);
      } else if (handle.kind === 'file') {
        try {
          const fh = handle as FileSystemFileHandle;
          const file = await fh.getFile();
          const ext = getExtension(file.name);
          entries.push({
            id: `fs:${rel}`,
            name: file.name,
            relativePath: rel,
            folderPath: prefix,
            size: file.size,
            lastModified: file.lastModified,
            mimeType: file.type,
            category: categorizeFile(file.name, file.type),
            extension: ext,
            handle: fh,
            parentHandle: dir,
            file,
          });
        } catch {
          // Skip unreadable file handle
        }
      }
    }
  }

  await walk(rootHandle, '');

  entries.sort((a, b) => {
    const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
    if (fCmp !== 0) return fCmp;
    return compareNatural(a.name, b.name);
  });

  return {
    entries,
    folders: Array.from(folderSet).sort(compareFolderPaths),
  };
}

const MAX_IN_MEMORY_MATERIALIZE_BYTES = 0x8000000; // 128 MB

export async function materializeFileBlob(file: File, fallbackMime?: string): Promise<Blob> {
  const mime = file.type || fallbackMime || 'application/octet-stream';
  const ext = getExtension(file.name);
  const isLargeVideo = (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) && file.size > 33554432;
  if (file.size > MAX_IN_MEMORY_MATERIALIZE_BYTES || isLargeVideo) return file;
  try {
    const buffer = await file.arrayBuffer();
    return new Blob([buffer], { type: mime });
  } catch {
    return file;
  }
}

export async function fileListToEntriesAsync(
  files: FileList | File[],
  targetFolder?: string
): Promise<{
  entries: FileEntry[];
  folders: string[];
  fallbackRecords: FallbackFileRecord[];
}> {
  const cleanTarget = targetFolder && targetFolder !== 'Internal Storage' ? targetFolder : '';
  const arr = Array.from(files);
  const entries: FileEntry[] = [];
  const folderSet = new Set<string>();
  const fallbackRecords: FallbackFileRecord[] = [];

  for (const file of arr) {
    if (file.name.startsWith('.')) continue;
    const rawParts = (file.webkitRelativePath || file.name).split('/').filter(Boolean);
    const rawFolder = rawParts.length > 1 ? rawParts.slice(0, -1).join('/') : '';
    const resolvedFolder = rawFolder
      ? cleanTarget
        ? `${cleanTarget}/${rawFolder}`
        : rawFolder
      : cleanTarget;
    const resolvedRel = resolvedFolder ? `${resolvedFolder}/${file.name}` : file.name;

    if (resolvedFolder) {
      const segs = resolvedFolder.split('/').filter(Boolean);
      let acc = '';
      for (const s of segs) {
        acc = acc ? `${acc}/${s}` : s;
        folderSet.add(acc);
      }
    }

    const id = `local:${resolvedRel}:${file.size}`;
    const durableBlob = await materializeFileBlob(file);
    const durableFile =
      durableBlob === file
        ? file
        : new File([durableBlob], file.name, {
            type: durableBlob.type || file.type,
            lastModified: file.lastModified,
          });

    entries.push({
      id,
      name: file.name,
      relativePath: resolvedRel,
      folderPath: resolvedFolder,
      size: file.size,
      lastModified: file.lastModified,
      mimeType: durableBlob.type || file.type,
      category: categorizeFile(file.name, durableBlob.type || file.type),
      extension: getExtension(file.name),
      file: durableFile,
    });

    fallbackRecords.push({
      id,
      name: file.name,
      relativePath: resolvedRel,
      folderPath: resolvedFolder,
      size: file.size,
      lastModified: file.lastModified,
      mimeType: durableBlob.type || file.type,
      blob: durableBlob,
    });
  }

  entries.sort((a, b) => {
    const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
    if (fCmp !== 0) return fCmp;
    return compareNatural(a.name, b.name);
  });

  return {
    entries,
    folders: Array.from(folderSet).sort(compareFolderPaths),
    fallbackRecords,
  };
}

export function fallbackRecordsToEntries(records: FallbackFileRecord[]): {
  entries: FileEntry[];
  folders: string[];
} {
  const folderSet = new Set<string>();
  const entries: FileEntry[] = [];

  for (const rec of records) {
    if (!rec || !rec.name || !rec.blob) continue;
    try {
      if (rec.folderPath) {
        const segs = rec.folderPath.split('/').filter(Boolean);
        let acc = '';
        for (const s of segs) {
          acc = acc ? `${acc}/${s}` : s;
          folderSet.add(acc);
        }
      }
      const file =
        rec.blob instanceof File && rec.blob.name === rec.name
          ? rec.blob
          : new File([rec.blob], rec.name, {
              type: rec.mimeType || (rec.blob instanceof Blob ? rec.blob.type : ''),
              lastModified: rec.lastModified,
            });
      entries.push({
        id: rec.id,
        name: rec.name,
        relativePath: rec.relativePath || rec.name,
        folderPath: rec.folderPath || '',
        size: rec.size || file.size,
        lastModified: rec.lastModified || Date.now(),
        mimeType: rec.mimeType || file.type,
        category: categorizeFile(rec.name, rec.mimeType || file.type),
        extension: getExtension(rec.name),
        file,
      });
    } catch {
      // Skip malformed stored record
    }
  }

  entries.sort((a, b) => {
    const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
    if (fCmp !== 0) return fCmp;
    return compareNatural(a.name, b.name);
  });

  return {
    entries,
    folders: Array.from(folderSet).sort(compareFolderPaths),
  };
}

export function findFolderCoverEntry(folderImages: FileEntry[]): FileEntry | undefined {
  if (folderImages.length === 0) return undefined;
  for (const pref of ['cover', 'folder', 'album', 'front', 'artwork', 'albumart', 'thumb']) {
    const match = folderImages.find((img) => {
      const base = img.name.replace(/\.[^.]+$/, '').toLowerCase();
      return base === pref || base.startsWith(`${pref}_`) || base.startsWith(`${pref}-`);
    });
    if (match) return match;
  }
  return undefined;
}

export async function resolveEntryFile(entry: FileEntry): Promise<File | null> {
  if (entry.handle) {
    try {
      return await entry.handle.getFile();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') return null;
      return entry.file ?? null;
    }
  }
  if (entry.file) return entry.file;
  if (entry.nativeUrl) {
    try {
      const res = await fetch(entry.nativeUrl);
      if (!res.ok) return null;
      const blob = await res.blob();
      return new File([blob], entry.name, {
        type: entry.mimeType || blob.type,
        lastModified: entry.lastModified,
      });
    } catch {
      return null;
    }
  }
  return null;
}

export async function writeBytesToFileHandle(
  handle: FileSystemFileHandle,
  bytes: Uint8Array
): Promise<boolean> {
  try {
    const writable = await handle.createWritable();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(copy.buffer);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function deleteEntryFromHandle(entry: FileEntry): Promise<boolean> {
  if (!entry.parentHandle) return false;
  try {
    await entry.parentHandle.removeEntry(entry.name);
    return true;
  } catch {
    return false;
  }
}

export async function renameEntryInHandle(entry: FileEntry, newName: string): Promise<boolean> {
  if (!entry.handle || !entry.parentHandle) return false;
  try {
    const movable = entry.handle as FileSystemFileHandle & { move?: (name: string) => Promise<void> };
    if (typeof movable.move === 'function') {
      await movable.move(newName);
      return true;
    }
    const file = await entry.handle.getFile();
    const targetHandle = await entry.parentHandle.getFileHandle(newName, { create: true });
    const writable = await targetHandle.createWritable();
    await writable.write(await file.arrayBuffer());
    await writable.close();
    await entry.parentHandle.removeEntry(entry.name);
    return true;
  } catch {
    return false;
  }
}

export async function createSubfolderInHandle(
  rootHandle: FileSystemDirectoryHandle,
  folderPath: string,
  newFolderName: string
): Promise<boolean> {
  try {
    let dir = rootHandle;
    if (folderPath) {
      for (const seg of folderPath.split('/').filter(Boolean)) {
        dir = await dir.getDirectoryHandle(seg, { create: false });
      }
    }
    await dir.getDirectoryHandle(newFolderName, { create: true });
    return true;
  } catch {
    return false;
  }
}

export async function writeUploadedFilesToDirectory(
  rootHandle: FileSystemDirectoryHandle,
  folderPath: string,
  files: FileList | File[]
): Promise<number> {
  let count = 0;
  let baseDir = rootHandle;
  if (folderPath) {
    for (const seg of folderPath.split('/').filter(Boolean)) {
      baseDir = await baseDir.getDirectoryHandle(seg, { create: true });
    }
  }
  for (const file of Array.from(files)) {
    try {
      const relParts = (file.webkitRelativePath || '').split('/').filter(Boolean);
      let targetDir = baseDir;
      if (relParts.length > 1) {
        const subSegs = relParts.slice(0, -1);
        for (const seg of subSegs) {
          targetDir = await targetDir.getDirectoryHandle(seg, { create: true });
        }
      }
      const fh = await targetDir.getFileHandle(file.name, { create: true });
      const writable = await fh.createWritable();
      await writable.write(await file.arrayBuffer());
      await writable.close();
      count++;
    } catch {
      // Skip write error on individual file
    }
  }
  return count;
}
