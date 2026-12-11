import type {
  AmbientAudioConfig,
  CachedLibrarySnapshot,
  FallbackFileRecord,
  FileEntry,
  GestureLockSettings,
  PdfDocState,
  PdfThemeId,
  PermissionsState,
  Playlist,
  SavedLink,
  SubtitleTrack,
  TrackMetadata,
  TrackRecord,
  VoiceReaderProfile,
  WallpaperConfig,
  WallpaperFolder,
  WallpaperItem,
} from '../types';
import { DEFAULT_GESTURE_LOCK_SETTINGS } from './gestureSecurity';
import { normalizePdfThemeId } from './pdfEngine';

const DB_NAME = 'kurodeck_local_db_v1';
const DB_VERSION = 1;
const STORES = {
  KV: 'kv',
  TRACK_META: 'track_meta',
  WALLPAPERS: 'wallpapers',
  PDF_STATES: 'pdf_states',
  PLAYLISTS: 'playlists',
  FALLBACK_FILES: 'fallback_files',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.KV)) db.createObjectStore(STORES.KV);
      if (!db.objectStoreNames.contains(STORES.TRACK_META))
        db.createObjectStore(STORES.TRACK_META, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.WALLPAPERS))
        db.createObjectStore(STORES.WALLPAPERS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.PDF_STATES))
        db.createObjectStore(STORES.PDF_STATES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.PLAYLISTS))
        db.createObjectStore(STORES.PLAYLISTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.FALLBACK_FILES))
        db.createObjectStore(STORES.FALLBACK_FILES, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORES.KV, 'readonly').objectStore(STORES.KV).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORES.KV, 'readwrite').objectStore(STORES.KV).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function putInStore<T>(storeName: string, item: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readwrite').objectStore(storeName).put(item);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readwrite').objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function clearStore(storeName: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readwrite').objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function saveRootDirectoryHandle(
  handle: FileSystemDirectoryHandle | null
): Promise<void> {
  await kvSet('rootDirectoryHandle', handle);
}

export async function loadRootDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  return (await kvGet<FileSystemDirectoryHandle | null>('rootDirectoryHandle')) ?? null;
}

export const DEFAULT_PERMISSIONS: PermissionsState = {
  musicAndAudio: false,
  photosAndVideos: false,
  allFilesAccess: false,
  realTimeSyncEnabled: true,
  displayOverOtherApps: false,
};

export async function loadPermissions(): Promise<PermissionsState> {
  const stored = await kvGet<Partial<PermissionsState>>('permissions');
  return stored ? { ...DEFAULT_PERMISSIONS, ...stored } : DEFAULT_PERMISSIONS;
}

export async function savePermissions(perms: PermissionsState): Promise<void> {
  await kvSet('permissions', perms);
}

export async function loadCachedLibrarySnapshot(): Promise<CachedLibrarySnapshot | null> {
  try {
    const snap = await kvGet<CachedLibrarySnapshot>('cachedLibrarySnapshot');
    if (!snap || !Array.isArray(snap.entries)) return null;
    return snap;
  } catch {
    return null;
  }
}

export async function saveCachedLibrarySnapshot(
  entries: FileEntry[],
  folders: string[],
  source: 'native' | 'fs',
  rootName?: string
): Promise<void> {
  try {
    await kvSet<CachedLibrarySnapshot>('cachedLibrarySnapshot', {
      entries: entries
        .filter((e) => (source === 'native' ? e.id.startsWith('native:') : e.id.startsWith('fs:')))
        .map((e) => ({
          id: e.id,
          name: e.name,
          relativePath: e.relativePath,
          folderPath: e.folderPath,
          size: e.size,
          lastModified: e.lastModified,
          mimeType: e.mimeType,
          category: e.category,
          extension: e.extension,
          nativeUrl: e.nativeUrl,
          nativePath: e.nativePath,
        })),
      folders,
      source,
      rootName,
      updatedAt: Date.now(),
    });
  } catch {
    // Ignore snapshot quota error
  }
}

export async function loadGestureLockSettings(): Promise<GestureLockSettings> {
  const stored = await kvGet<Partial<GestureLockSettings>>('gestureLockSettings');
  if (!stored) return DEFAULT_GESTURE_LOCK_SETTINGS;
  return {
    ...DEFAULT_GESTURE_LOCK_SETTINGS,
    ...stored,
    lockedFolderPaths: Array.isArray(stored.lockedFolderPaths) ? stored.lockedFolderPaths : [],
  };
}

export async function saveGestureLockSettings(settings: GestureLockSettings): Promise<void> {
  await kvSet('gestureLockSettings', settings);
}

export async function loadAllTrackRecords(): Promise<Record<string, TrackRecord>> {
  const rows = await getAllFromStore<TrackRecord>(STORES.TRACK_META);
  const map: Record<string, TrackRecord> = {};
  for (const row of rows) map[row.id] = row;
  return map;
}

export async function saveTrackRecord(record: TrackRecord): Promise<void> {
  await putInStore(STORES.TRACK_META, record);
}

export async function deleteTrackRecord(id: string): Promise<void> {
  await deleteFromStore(STORES.TRACK_META, id);
}

export async function loadPlaylists(): Promise<Playlist[]> {
  return getAllFromStore<Playlist>(STORES.PLAYLISTS);
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  await putInStore(STORES.PLAYLISTS, playlist);
}

export async function deletePlaylist(id: string): Promise<void> {
  await deleteFromStore(STORES.PLAYLISTS, id);
}

export const MAX_WALLPAPER_ROTATION_MINUTES = 30 * 24 * 60; // 30 days (43,200 minutes)

export function clampWallpaperIntervalMinutes(minutes: unknown, fallback = 1): number {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return fallback;
  return Math.min(MAX_WALLPAPER_ROTATION_MINUTES, Math.max(1, Math.round(minutes)));
}

export const DEFAULT_WALLPAPER_CONFIG: WallpaperConfig = {
  activeWallpaperId: null,
  scope: 'global',
  dimOpacity: 24,
  blurPx: 0,
  fit: 'cover',
  source: 'wallpaper',
  songTrackId: null,
  activeFolderId: null,
  rotationEnabled: false,
  rotationIntervalMinutes: 1,
  rotationOrder: 'sequential',
  rotationLastChangedAt: 0,
  selectedPlaylistId: null,
  playlistRules: [],
};

export async function loadWallpapers(): Promise<WallpaperItem[]> {
  return (await getAllFromStore<WallpaperItem>(STORES.WALLPAPERS)).sort(
    (a, b) => b.createdAt - a.createdAt
  );
}

export async function saveWallpaper(item: WallpaperItem): Promise<void> {
  await putInStore(STORES.WALLPAPERS, item);
}

export async function deleteWallpaper(id: string): Promise<void> {
  await deleteFromStore(STORES.WALLPAPERS, id);
}

export async function loadWallpaperFolders(): Promise<WallpaperFolder[]> {
  const rows = (await kvGet<WallpaperFolder[]>('wallpaperFolders')) ?? [];
  return Array.isArray(rows)
    ? rows
        .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
        .map((f) => ({
          ...f,
          wallpaperIds: Array.isArray(f.wallpaperIds)
            ? f.wallpaperIds.filter((id): id is string => typeof id === 'string')
            : [],
          createdAt: typeof f.createdAt === 'number' ? f.createdAt : Date.now(),
        }))
    : [];
}

export async function saveWallpaperFolders(folders: WallpaperFolder[]): Promise<void> {
  await kvSet('wallpaperFolders', folders);
}

export async function loadWallpaperConfig(): Promise<WallpaperConfig> {
  const stored = await kvGet<Partial<WallpaperConfig>>('wallpaperConfig');
  if (!stored) return DEFAULT_WALLPAPER_CONFIG;
  return {
    ...DEFAULT_WALLPAPER_CONFIG,
    ...stored,
    rotationIntervalMinutes: clampWallpaperIntervalMinutes(stored.rotationIntervalMinutes, 1),
    playlistRules: Array.isArray(stored.playlistRules)
      ? stored.playlistRules.map((r) => ({
          ...r,
          intervalMinutes: clampWallpaperIntervalMinutes(r.intervalMinutes, 60),
          order: r.order === 'shuffle' ? 'shuffle' : 'sequential',
          enabled: r.enabled !== false,
        }))
      : [],
  };
}

export async function saveWallpaperConfig(config: WallpaperConfig): Promise<void> {
  await kvSet('wallpaperConfig', config);
}

const AMBIENT_AUDIO_STORAGE_KEY = 'symphony_ambient_audio_v1';
export const DEFAULT_AMBIENT_AUDIO_CONFIG: AmbientAudioConfig = {
  enabled: false,
  trackId: null,
  volume: 0.25,
  loop: true,
  playbackRate: 1,
  playMode: 'with-audiobook',
};

export function loadAmbientAudioConfig(): AmbientAudioConfig {
  try {
    const raw = localStorage.getItem(AMBIENT_AUDIO_STORAGE_KEY);
    if (!raw) return DEFAULT_AMBIENT_AUDIO_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AmbientAudioConfig>;
    return {
      ...DEFAULT_AMBIENT_AUDIO_CONFIG,
      ...parsed,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.min(1, Math.max(0, parsed.volume))
          : DEFAULT_AMBIENT_AUDIO_CONFIG.volume,
      playbackRate:
        typeof parsed.playbackRate === 'number' && Number.isFinite(parsed.playbackRate)
          ? Math.min(1.5, Math.max(0.5, parsed.playbackRate))
          : DEFAULT_AMBIENT_AUDIO_CONFIG.playbackRate,
    };
  } catch {
    return DEFAULT_AMBIENT_AUDIO_CONFIG;
  }
}

export function saveAmbientAudioConfig(config: AmbientAudioConfig): void {
  try {
    localStorage.setItem(AMBIENT_AUDIO_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota failure
  }
}

export async function loadPdfStates(): Promise<Record<string, PdfDocState>> {
  const rows = await getAllFromStore<PdfDocState>(STORES.PDF_STATES);
  const map: Record<string, PdfDocState> = {};
  for (const r of rows) map[r.id] = r;
  return map;
}

export async function savePdfState(state: PdfDocState): Promise<void> {
  await putInStore(STORES.PDF_STATES, state);
}

export async function deletePdfState(id: string): Promise<void> {
  await deleteFromStore(STORES.PDF_STATES, id);
}

export async function loadActivePdfTheme(): Promise<PdfThemeId> {
  return normalizePdfThemeId(await kvGet<string>('activePdfTheme'));
}

export async function saveActivePdfTheme(theme: PdfThemeId): Promise<void> {
  await kvSet('activePdfTheme', normalizePdfThemeId(theme));
}

export async function loadUniverseImages(): Promise<Record<string, string>> {
  return (await kvGet<Record<string, string>>('universeImages')) ?? {};
}

export async function saveUniverseImage(
  themeId: string,
  imageDataUrl: string
): Promise<Record<string, string>> {
  const next = { ...(await loadUniverseImages()), [themeId]: imageDataUrl };
  await kvSet('universeImages', next);
  return next;
}

export async function deleteUniverseImage(themeId: string): Promise<Record<string, string>> {
  const next = { ...(await loadUniverseImages()) };
  delete next[themeId];
  await kvSet('universeImages', next);
  return next;
}

export async function loadSavedLinks(): Promise<SavedLink[]> {
  return (await kvGet<SavedLink[]>('savedLinks')) ?? [];
}

export async function saveSavedLinks(links: SavedLink[]): Promise<void> {
  await kvSet('savedLinks', links);
}

const CUSTOM_VOICE_READERS_LS_KEY = 'symphony_custom_voice_readers_v1';
const ACTIVE_VOICE_READER_LS_KEY = 'symphony_active_voice_reader_id_v1';

export function loadCustomVoiceReadersSync(): VoiceReaderProfile[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_VOICE_READERS_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is VoiceReaderProfile =>
        Boolean(r && typeof r.id === 'string' && typeof r.name === 'string')
    );
  } catch {
    return [];
  }
}

export function loadActiveVoiceReaderIdSync(): string {
  try {
    if (typeof localStorage === 'undefined') return 'builtin:kore-audiobook';
    return localStorage.getItem(ACTIVE_VOICE_READER_LS_KEY) || 'builtin:kore-audiobook';
  } catch {
    return 'builtin:kore-audiobook';
  }
}

export async function loadCustomVoiceReaders(): Promise<VoiceReaderProfile[]> {
  const fromLs = loadCustomVoiceReadersSync();
  const fromIdb = ((await kvGet<VoiceReaderProfile[]>('customVoiceReaders')) ?? []).filter(
    (r): r is VoiceReaderProfile =>
      Boolean(r && typeof r.id === 'string' && typeof r.name === 'string')
  );
  if (fromIdb.length === 0) return fromLs;
  const seen = new Set(fromIdb.map((r) => r.id));
  return [...fromIdb, ...fromLs.filter((r) => !seen.has(r.id))];
}

export async function saveCustomVoiceReaders(readers: VoiceReaderProfile[]): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_VOICE_READERS_LS_KEY, JSON.stringify(readers));
    }
  } catch {
    // Ignore localStorage quota failure
  }
  await kvSet('customVoiceReaders', readers);
}

export async function loadActiveVoiceReaderId(): Promise<string> {
  const idbVal = await kvGet<string>('activeVoiceReaderId');
  return idbVal || loadActiveVoiceReaderIdSync();
}

export async function saveActiveVoiceReaderId(id: string): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_VOICE_READER_LS_KEY, id);
    }
  } catch {
    // Ignore localStorage quota failure
  }
  await kvSet('activeVoiceReaderId', id);
}

export async function loadTtsServerUrl(): Promise<string> {
  return (await kvGet<string>('ttsServerUrl')) ?? '';
}

export async function saveTtsServerUrl(url: string): Promise<void> {
  await kvSet('ttsServerUrl', url.trim());
}

interface TtsCacheItem {
  key: string;
  audioDataUrl: string;
  savedAt: number;
}

export async function loadCachedTtsAudio(key: string): Promise<string | null> {
  try {
    const list = (await kvGet<TtsCacheItem[]>('ttsAudioCache')) ?? [];
    const found = list.find((e) => e.key === key);
    return found ? found.audioDataUrl : null;
  } catch {
    return null;
  }
}

export async function saveCachedTtsAudio(key: string, audioDataUrl: string): Promise<void> {
  try {
    const list = (await kvGet<TtsCacheItem[]>('ttsAudioCache')) ?? [];
    const filtered = list.filter((e) => e.key !== key);
    await kvSet('ttsAudioCache', [{ key, audioDataUrl, savedAt: Date.now() }, ...filtered].slice(0, 36));
  } catch {
    // Ignore cache write error
  }
}

export async function loadFallbackFiles(): Promise<FallbackFileRecord[]> {
  try {
    return await getAllFromStore<FallbackFileRecord>(STORES.FALLBACK_FILES);
  } catch {
    return [];
  }
}

export async function updateFallbackFileData(
  id: string,
  blob: Blob,
  preserveLastModified?: number
): Promise<boolean> {
  try {
    const db = await openDB();
    const existing = await new Promise<FallbackFileRecord | undefined>((resolve, reject) => {
      const req = db
        .transaction(STORES.FALLBACK_FILES, 'readonly')
        .objectStore(STORES.FALLBACK_FILES)
        .get(id);
      req.onsuccess = () => resolve(req.result as FallbackFileRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!existing) return false;
    await putInStore(STORES.FALLBACK_FILES, {
      ...existing,
      size: blob.size,
      lastModified:
        preserveLastModified && preserveLastModified > 0
          ? preserveLastModified
          : existing.lastModified,
      mimeType: blob.type || existing.mimeType,
      blob,
    });
    return true;
  } catch {
    return false;
  }
}

export async function saveFallbackFilesBatch(items: FallbackFileRecord[]): Promise<number> {
  if (items.length === 0) return 0;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORES.FALLBACK_FILES, 'readwrite');
      const store = tx.objectStore(STORES.FALLBACK_FILES);
      for (const item of items) store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
    return items.length;
  } catch {
    let saved = 0;
    for (const item of items) {
      try {
        await putInStore(STORES.FALLBACK_FILES, item);
        saved++;
      } catch {
        // Ignore individual quota error
      }
    }
    return saved;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      if (await navigator.storage.persisted?.()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore storage persistence error
  }
  return false;
}

export async function deleteFallbackFile(id: string): Promise<void> {
  await deleteFromStore(STORES.FALLBACK_FILES, id);
}

export async function clearAllUploadedLibraryData(): Promise<void> {
  await Promise.all([
    clearStore(STORES.FALLBACK_FILES),
    clearStore(STORES.TRACK_META),
    clearStore(STORES.PLAYLISTS),
    clearStore(STORES.PDF_STATES),
    clearStore(STORES.WALLPAPERS),
    deleteFromStore(STORES.KV, 'wallpaperFolders'),
    deleteFromStore(STORES.KV, 'cachedLibrarySnapshot'),
    deleteFromStore(STORES.KV, 'rootDirHandle'),
    deleteFromStore(STORES.KV, 'rootDirectoryHandle'),
  ]);
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORES.KV, 'readwrite');
      const store = tx.objectStore(STORES.KV);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result : [];
        for (const k of keys) {
          if (typeof k === 'string' && (k.startsWith('subtitles:') || k.startsWith('videoBookmarks:'))) {
            store.delete(k);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore KV key cleanup error
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(VIDEO_PROGRESS_LS_KEY);
      localStorage.removeItem(VIDEO_BOOKMARKS_LS_KEY);
      localStorage.removeItem('symphony_queue_ids_v1');
      localStorage.removeItem('symphony_last_track_id_v1');
    }
  } catch {
    // Ignore localStorage cleanup error
  }
}

export function trackMetadataFromRecord(
  id: string,
  fallbackTitle: string,
  rec?: TrackRecord,
  fallbackAddedAt?: number
): TrackMetadata {
  return {
    id,
    title: rec?.title || fallbackTitle,
    artist: rec?.artist || '<unknown>',
    album: rec?.album || '',
    genre: rec?.genre || '',
    year: rec?.year,
    duration: rec?.duration || 0,
    hasCustomCover: rec?.hasCustomCover || false,
    playCount: rec?.playCount || 0,
    lastPlayedAt: rec?.lastPlayedAt || 0,
    addedAt: rec?.addedAt || fallbackAddedAt || Date.now(),
    isFavorite: rec?.isFavorite || false,
    resumePositionSec: rec?.resumePositionSec || 0,
    completed: rec?.completed || false,
    bookmarks: Array.isArray(rec?.bookmarks) ? rec.bookmarks : [],
    videoWidth: rec?.videoWidth,
    videoHeight: rec?.videoHeight,
    importedAt: rec?.importedAt,
    isAudiobook: Boolean(rec?.isAudiobook),
    lyrics: rec?.lyrics,
  };
}

export async function loadVideoSubtitles(videoId: string): Promise<SubtitleTrack[]> {
  if (!videoId) return [];
  try {
    return (await kvGet<SubtitleTrack[]>(`subtitles:${videoId}`)) ?? [];
  } catch {
    return [];
  }
}

export async function saveVideoSubtitles(videoId: string, tracks: SubtitleTrack[]): Promise<void> {
  if (!videoId) return;
  try {
    await kvSet(`subtitles:${videoId}`, tracks);
  } catch {
    // Ignore storage error
  }
}

const VIDEO_PROGRESS_LS_KEY = 'symphony_video_progress_v1';
const VIDEO_BOOKMARKS_LS_KEY = 'symphony_video_bookmarks_v1';

export function loadVideoProgressMapSync(): Record<string, { currentTime: number; duration: number; updatedAt: number }> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(VIDEO_PROGRESS_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, { currentTime: number; duration: number; updatedAt: number }>;
  } catch {
    return {};
  }
}

export function saveVideoProgressSync(videoId: string, currentTime: number, duration: number): void {
  if (!videoId || !Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const map = loadVideoProgressMapSync();
    const isFinished = duration > 8 && currentTime >= duration - 2;
    if (isFinished || currentTime < 2) {
      delete map[videoId];
    } else {
      map[videoId] = {
        currentTime: Math.round(currentTime * 10) / 10,
        duration: Math.round(duration * 10) / 10,
        updatedAt: Date.now(),
      };
    }
    const keys = Object.keys(map);
    if (keys.length > 160) {
      keys
        .sort((a, b) => (map[a]?.updatedAt || 0) - (map[b]?.updatedAt || 0))
        .slice(0, keys.length - 160)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(VIDEO_PROGRESS_LS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota failure
  }
}

export function loadVideoBookmarksSync(videoId: string): Array<{ id: string; videoId: string; timeSec: number; label: string; createdAt: number }> {
  if (!videoId) return [];
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(VIDEO_BOOKMARKS_LS_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, Array<{ id: string; videoId: string; timeSec: number; label: string; createdAt: number }>>;
    const list = map?.[videoId];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function loadVideoBookmarks(videoId: string): Promise<Array<{ id: string; videoId: string; timeSec: number; label: string; createdAt: number }>> {
  if (!videoId) return [];
  const local = loadVideoBookmarksSync(videoId);
  try {
    const idb = await kvGet<Array<{ id: string; videoId: string; timeSec: number; label: string; createdAt: number }>>(`videoBookmarks:${videoId}`);
    if (Array.isArray(idb) && idb.length > 0) return idb;
  } catch {
    // Ignore storage read failure
  }
  return local;
}

export async function saveVideoBookmarks(
  videoId: string,
  bookmarks: Array<{ id: string; videoId: string; timeSec: number; label: string; createdAt: number }>
): Promise<void> {
  if (!videoId) return;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(VIDEO_BOOKMARKS_LS_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, typeof bookmarks>) : {};
      map[videoId] = bookmarks;
      localStorage.setItem(VIDEO_BOOKMARKS_LS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore quota failure
  }
  try {
    await kvSet(`videoBookmarks:${videoId}`, bookmarks);
  } catch {
    // Ignore storage write failure
  }
}

const BACKUP_LOCAL_STORAGE_KEYS = [
  'symphony_queue_ids_v1',
  'symphony_last_track_id_v1',
  'symphony_active_workspace_v1',
  'symphony_audiobook_speed_v1',
  'symphony_auto_audiobook_min_v1',
  'symphony_audio_engine_settings_v1',
  'symphony_custom_voice_readers_v1',
  'symphony_active_voice_reader_id_v1',
  VIDEO_PROGRESS_LS_KEY,
  VIDEO_BOOKMARKS_LS_KEY,
];

const BACKUP_KV_KEYS = [
  'wallpaperConfig',
  'wallpaperFolders',
  'activePdfTheme',
  'savedLinks',
  'customVoiceReaders',
  'activeVoiceReaderId',
  'ttsServerUrl',
  'gestureLockSettings',
  'permissions',
];

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode blob'));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlobSafe(dataUrl: string): Blob | undefined {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return undefined;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx <= 5) return undefined;
  const header = dataUrl.slice(5, commaIdx);
  const base64Part = dataUrl.slice(commaIdx + 1);
  if (!header.includes(';base64')) return undefined;
  const mime = header.split(';')[0] || 'image/jpeg';
  if (!mime.startsWith('image/')) return undefined;
  try {
    const binary = atob(base64Part);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return undefined;
  }
}

export async function exportLibraryBackup(): Promise<string> {
  const [playlists, pdfStates, rawTrackMeta] = await Promise.all([
    getAllFromStore<Playlist>(STORES.PLAYLISTS),
    getAllFromStore<PdfDocState>(STORES.PDF_STATES),
    getAllFromStore<TrackRecord>(STORES.TRACK_META),
  ]);

  const kv: Record<string, unknown> = {};
  for (const key of BACKUP_KV_KEYS) {
    try {
      const val = await kvGet(key);
      if (val !== undefined) kv[key] = val;
    } catch {
      // Ignore unreadable key
    }
  }

  const trackMeta: Array<Omit<TrackRecord, 'coverBlob'> & { coverDataUrl?: string }> = [];
  for (const rec of rawTrackMeta) {
    const { coverBlob, ...rest } = rec;
    const item: Omit<TrackRecord, 'coverBlob'> & { coverDataUrl?: string } = { ...rest };
    if (coverBlob && coverBlob.size > 0 && coverBlob.size <= 524288) {
      try {
        item.coverDataUrl = await blobToDataUrl(coverBlob);
      } catch {
        // Skip oversized or unreadable artwork
      }
    }
    trackMeta.push(item);
  }

  const localStorageData: Record<string, string> = {};
  if (typeof localStorage !== 'undefined') {
    for (const key of BACKUP_LOCAL_STORAGE_KEYS) {
      try {
        const val = localStorage.getItem(key);
        if (val !== null) localStorageData[key] = val;
      } catch {
        // Ignore storage error
      }
    }
  }

  return JSON.stringify({
    version: 1,
    app: 'Fang of Justice',
    exportedAt: Date.now(),
    kv,
    localStorage: localStorageData,
    playlists,
    pdfStates,
    trackMeta,
  });
}

export async function importLibraryBackup(jsonText: string): Promise<{
  playlistsRestored: number;
  tracksRestored: number;
  pdfsRestored: number;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid backup file — expected JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid backup format');
  const data = parsed as Record<string, unknown>;
  if (data.version !== 1) throw new Error('Unsupported backup version');

  if (data.kv && typeof data.kv === 'object') {
    const kvObj = data.kv as Record<string, unknown>;
    for (const key of BACKUP_KV_KEYS) {
      if (key in kvObj && kvObj[key] !== undefined) {
        await kvSet(
          key,
          key === 'activePdfTheme' && typeof kvObj[key] === 'string'
            ? normalizePdfThemeId(kvObj[key])
            : kvObj[key]
        );
      }
    }
  }

  let playlistsRestored = 0;
  if (Array.isArray(data.playlists)) {
    for (const pl of data.playlists) {
      if (
        pl &&
        typeof pl === 'object' &&
        typeof (pl as Playlist).id === 'string' &&
        typeof (pl as Playlist).name === 'string' &&
        Array.isArray((pl as Playlist).trackIds)
      ) {
        const cleanPl = pl as Playlist;
        await putInStore(STORES.PLAYLISTS, {
          ...cleanPl,
          trackIds: cleanPl.trackIds.filter((id): id is string => typeof id === 'string'),
        });
        playlistsRestored++;
      }
    }
  }

  let pdfsRestored = 0;
  if (Array.isArray(data.pdfStates)) {
    for (const pdf of data.pdfStates) {
      if (pdf && typeof pdf === 'object' && typeof (pdf as PdfDocState).id === 'string') {
        await putInStore(STORES.PDF_STATES, pdf);
        pdfsRestored++;
      }
    }
  }

  let tracksRestored = 0;
  if (Array.isArray(data.trackMeta)) {
    for (const rawRec of data.trackMeta) {
      if (!rawRec || typeof rawRec !== 'object' || typeof (rawRec as TrackRecord).id !== 'string') {
        continue;
      }
      const typed = rawRec as Omit<TrackRecord, 'coverBlob'> & { coverDataUrl?: string };
      const { coverDataUrl, ...rest } = typed;
      const coverBlob = coverDataUrl ? dataUrlToBlobSafe(coverDataUrl) : undefined;
      const restored: TrackRecord = {
        ...rest,
        id: typed.id,
        playCount: typeof typed.playCount === 'number' ? typed.playCount : 0,
        lastPlayedAt: typeof typed.lastPlayedAt === 'number' ? typed.lastPlayedAt : 0,
        addedAt: typeof typed.addedAt === 'number' ? typed.addedAt : Date.now(),
        isFavorite: Boolean(typed.isFavorite),
        ...(coverBlob ? { coverBlob } : {}),
      };
      await putInStore(STORES.TRACK_META, restored);
      tracksRestored++;
    }
  }

  if (typeof localStorage !== 'undefined' && data.localStorage && typeof data.localStorage === 'object') {
    const lsObj = data.localStorage as Record<string, unknown>;
    for (const key of BACKUP_LOCAL_STORAGE_KEYS) {
      const val = lsObj[key];
      if (typeof val === 'string') {
        try {
          localStorage.setItem(key, val);
        } catch {
          // Ignore quota error
        }
      }
    }
  }

  return { playlistsRestored, tracksRestored, pdfsRestored };
}
