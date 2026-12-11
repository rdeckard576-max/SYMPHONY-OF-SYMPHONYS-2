import type {
  AmbientAudioConfig,
  BackupCategory,
  BackupInspectResult,
  BackupRestoreMode,
  BackupRestoreSummary,
  CachedLibrarySnapshot,
  FallbackFileRecord,
  FileEntry,
  FolderPreferences,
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
    playHistory: Array.isArray(rec?.playHistory) ? rec.playHistory : undefined,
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

const FOLDER_PREFS_LS_KEY = 'symphony_folder_prefs_v1';
const LAST_BACKUP_AT_LS_KEY = 'symphony_last_backup_at_v1';

export const DEFAULT_FOLDER_PREFERENCES: FolderPreferences = {
  pinnedFolders: [],
  excludedFolders: [],
  lastBrowsePath: '',
};

export function normalizeFolderPrefPath(path: string): string {
  return String(path || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

export async function loadFolderPreferences(): Promise<FolderPreferences> {
  try {
    const idb = await kvGet<Partial<FolderPreferences>>('folderPrefs');
    if (idb && typeof idb === 'object') {
      return {
        pinnedFolders: Array.isArray(idb.pinnedFolders)
          ? Array.from(new Set(idb.pinnedFolders.map(normalizeFolderPrefPath).filter(Boolean)))
          : [],
        excludedFolders: Array.isArray(idb.excludedFolders)
          ? Array.from(new Set(idb.excludedFolders.map(normalizeFolderPrefPath).filter(Boolean)))
          : [],
        lastBrowsePath:
          typeof idb.lastBrowsePath === 'string' ? normalizeFolderPrefPath(idb.lastBrowsePath) : '',
      };
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FOLDER_PREFS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FolderPreferences>;
        return {
          pinnedFolders: Array.isArray(parsed.pinnedFolders)
            ? Array.from(new Set(parsed.pinnedFolders.map(normalizeFolderPrefPath).filter(Boolean)))
            : [],
          excludedFolders: Array.isArray(parsed.excludedFolders)
            ? Array.from(new Set(parsed.excludedFolders.map(normalizeFolderPrefPath).filter(Boolean)))
            : [],
          lastBrowsePath:
            typeof parsed.lastBrowsePath === 'string'
              ? normalizeFolderPrefPath(parsed.lastBrowsePath)
              : '',
        };
      }
    }
  } catch {
    // Ignore parse error
  }
  return DEFAULT_FOLDER_PREFERENCES;
}

export async function saveFolderPreferences(prefs: FolderPreferences): Promise<void> {
  const clean: FolderPreferences = {
    pinnedFolders: Array.from(new Set(prefs.pinnedFolders.map(normalizeFolderPrefPath).filter(Boolean))),
    excludedFolders: Array.from(
      new Set(prefs.excludedFolders.map(normalizeFolderPrefPath).filter(Boolean))
    ),
    lastBrowsePath: prefs.lastBrowsePath ? normalizeFolderPrefPath(prefs.lastBrowsePath) : '',
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FOLDER_PREFS_LS_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore quota failure
  }
  try {
    await kvSet('folderPrefs', clean);
  } catch {
    // Ignore storage failure
  }
}

export function loadLastBackupAtSync(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const n = Number(localStorage.getItem(LAST_BACKUP_AT_LS_KEY) || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveLastBackupAtSync(timestamp = Date.now()): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_BACKUP_AT_LS_KEY, String(timestamp));
    }
  } catch {
    // Ignore
  }
}

const BACKUP_SETTINGS_LS_KEYS = [
  'symphony_audio_engine_settings_v1',
  'symphony_ambient_audio_v1',
  'symphony_audiobook_speed_v1',
  'symphony_auto_audiobook_min_v1',
  'symphony_player_fullbleed',
  'kurodeck_ignore_track_art',
  'symphony_device_layout_mode_v1',
  'symphony_audio_sort_v2',
  'symphony_pdf_sort_v1',
  'symphony_files_sort_v1',
  'kurodeck_pdf_sound',
  'symphony_active_workspace_v1',
];

const BACKUP_PLAY_STATS_LS_KEYS = [
  VIDEO_PROGRESS_LS_KEY,
  VIDEO_BOOKMARKS_LS_KEY,
  'symphony_video_favorites_v1',
  'symphony_lyric_offsets_v1',
];

const BACKUP_FOLDERS_LS_KEYS = [
  FOLDER_PREFS_LS_KEY,
  'kurodeck_files_show_groups',
  'kurodeck_files_group_by',
];

const BACKUP_PLAYLIST_LS_KEYS = [
  'symphony_queue_ids_v1',
  'symphony_last_track_id_v1',
];

const BACKUP_VOICE_LS_KEYS = [
  CUSTOM_VOICE_READERS_LS_KEY,
  ACTIVE_VOICE_READER_LS_KEY,
];

const BACKUP_LOCAL_STORAGE_KEYS = [
  ...BACKUP_SETTINGS_LS_KEYS,
  ...BACKUP_PLAY_STATS_LS_KEYS,
  ...BACKUP_FOLDERS_LS_KEYS,
  ...BACKUP_PLAYLIST_LS_KEYS,
  ...BACKUP_VOICE_LS_KEYS,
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
  'folderPrefs',
];

const ALL_BACKUP_CATEGORIES: BackupCategory[] = [
  'settings',
  'playStats',
  'folders',
  'playlists',
  'pdfAndVoice',
  'wallpapers',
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

function dataUrlToBlobSafe(dataUrl: string, allowAnyMime = false): Blob | undefined {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return undefined;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx <= 5) return undefined;
  const header = dataUrl.slice(5, commaIdx);
  const base64Part = dataUrl.slice(commaIdx + 1);
  if (!header.includes(';base64')) return undefined;
  const mime = header.split(';')[0] || 'image/jpeg';
  if (!allowAnyMime && !mime.startsWith('image/')) return undefined;
  try {
    const binary = atob(base64Part);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return undefined;
  }
}

function readLocalStorageKeys(keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof localStorage === 'undefined') return out;
  for (const key of keys) {
    try {
      const val = localStorage.getItem(key);
      if (val !== null) out[key] = val;
    } catch {
      // Ignore read error
    }
  }
  return out;
}

function normalizeMatchPath(p?: string): string {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
}

function buildLibraryMatcher(entries: FileEntry[]) {
  const byId = new Map<string, FileEntry>();
  const byRelPath = new Map<string, FileEntry>();
  const byFolderName = new Map<string, FileEntry>();
  const nameCounts = new Map<string, number>();
  const byUniqueName = new Map<string, FileEntry>();

  for (const e of entries) {
    byId.set(e.id, e);
    const rel = normalizeMatchPath(e.relativePath);
    if (rel) byRelPath.set(rel, e);
    const fn = e.name.trim().toLowerCase();
    const fp = normalizeMatchPath(e.folderPath);
    if (fn) {
      byFolderName.set(fp ? `${fp}/${fn}` : fn, e);
      nameCounts.set(fn, (nameCounts.get(fn) || 0) + 1);
      byUniqueName.set(fn, e);
    }
  }
  for (const [fn, count] of nameCounts.entries()) {
    if (count > 1) byUniqueName.delete(fn);
  }

  return {
    resolveId(
      id?: string,
      relativePath?: string,
      folderPath?: string,
      fileName?: string
    ): string | null {
      if (id && byId.has(id)) return id;
      const rel = normalizeMatchPath(relativePath);
      if (rel && byRelPath.has(rel)) return byRelPath.get(rel)!.id;
      const fp = normalizeMatchPath(folderPath);
      const fn = String(fileName || (rel ? rel.split('/').pop() : '') || '')
        .trim()
        .toLowerCase();
      if (fn) {
        const key = fp ? `${fp}/${fn}` : fn;
        if (byFolderName.has(key)) return byFolderName.get(key)!.id;
        if (byUniqueName.has(fn)) return byUniqueName.get(fn)!.id;
      }
      return null;
    },
  };
}

export async function exportLibraryBackup(
  selectedCategories: BackupCategory[] = ['settings', 'playStats', 'folders', 'playlists', 'pdfAndVoice'],
  context?: {
    entries?: FileEntry[];
    folders?: string[];
    queueIds?: string[];
    currentTrackId?: string | null;
  }
): Promise<string> {
  const catSet = new Set<BackupCategory>(selectedCategories);
  const entryById = new Map<string, FileEntry>();
  for (const e of context?.entries || []) entryById.set(e.id, e);

  const [playlistsRaw, pdfStates, rawTrackMeta, folderPrefs, wallpapersRaw] = await Promise.all([
    catSet.has('playlists') ? getAllFromStore<Playlist>(STORES.PLAYLISTS) : Promise.resolve([]),
    catSet.has('pdfAndVoice') ? getAllFromStore<PdfDocState>(STORES.PDF_STATES) : Promise.resolve([]),
    catSet.has('playStats') ? getAllFromStore<TrackRecord>(STORES.TRACK_META) : Promise.resolve([]),
    catSet.has('folders') ? loadFolderPreferences() : Promise.resolve(DEFAULT_FOLDER_PREFERENCES),
    catSet.has('wallpapers') ? loadWallpapers() : Promise.resolve([]),
  ]);

  const kvKeysToExport: string[] = [];
  if (catSet.has('settings')) kvKeysToExport.push('permissions', 'gestureLockSettings');
  if (catSet.has('folders')) {
    kvKeysToExport.push('folderPrefs', 'wallpaperFolders');
    if (!kvKeysToExport.includes('gestureLockSettings')) kvKeysToExport.push('gestureLockSettings');
  }
  if (catSet.has('pdfAndVoice')) {
    kvKeysToExport.push(
      'activePdfTheme',
      'savedLinks',
      'customVoiceReaders',
      'activeVoiceReaderId',
      'ttsServerUrl'
    );
  }
  if (catSet.has('wallpapers')) {
    if (!kvKeysToExport.includes('wallpaperFolders')) kvKeysToExport.push('wallpaperFolders');
    kvKeysToExport.push('wallpaperConfig');
  }

  const kv: Record<string, unknown> = {};
  for (const key of kvKeysToExport) {
    try {
      const val = await kvGet(key);
      if (val !== undefined) kv[key] = val;
    } catch {
      // Ignore unreadable key
    }
  }

  const lsKeys: string[] = [];
  if (catSet.has('settings')) lsKeys.push(...BACKUP_SETTINGS_LS_KEYS);
  if (catSet.has('playStats')) lsKeys.push(...BACKUP_PLAY_STATS_LS_KEYS);
  if (catSet.has('folders')) lsKeys.push(...BACKUP_FOLDERS_LS_KEYS);
  if (catSet.has('playlists')) lsKeys.push(...BACKUP_PLAYLIST_LS_KEYS);
  if (catSet.has('pdfAndVoice')) lsKeys.push(...BACKUP_VOICE_LS_KEYS);
  const localStorageData = readLocalStorageKeys(Array.from(new Set(lsKeys)));

  const trackMeta: Array<
    Omit<TrackRecord, 'coverBlob'> & { coverDataUrl?: string }
  > = [];
  if (catSet.has('playStats')) {
    for (const rec of rawTrackMeta) {
      const { coverBlob, ...rest } = rec;
      const liveEntry = entryById.get(rec.id);
      const item: Omit<TrackRecord, 'coverBlob'> & { coverDataUrl?: string } = {
        ...rest,
        relativePath: rec.relativePath || liveEntry?.relativePath,
        folderPath: rec.folderPath || liveEntry?.folderPath,
        fileName: rec.fileName || liveEntry?.name,
      };
      if (coverBlob && coverBlob.size > 0 && coverBlob.size <= 524288) {
        try {
          item.coverDataUrl = await blobToDataUrl(coverBlob);
        } catch {
          // Skip oversized or unreadable artwork
        }
      }
      trackMeta.push(item);
    }
  }

  const playlists = playlistsRaw.map((pl) => ({
    ...pl,
    trackPaths: pl.trackIds.map((id) => {
      const e = entryById.get(id);
      return e
        ? { id, relativePath: e.relativePath, folderPath: e.folderPath, fileName: e.name }
        : { id };
    }),
  }));

  const queueIds = context?.queueIds || [];
  const queuePaths = queueIds.map((id) => {
    const e = entryById.get(id);
    return e
      ? { id, relativePath: e.relativePath, folderPath: e.folderPath, fileName: e.name }
      : { id };
  });
  const currentEntry = context?.currentTrackId ? entryById.get(context.currentTrackId) : undefined;

  const exportedWallpapers: Array<{
    id: string;
    name: string;
    size: number;
    mimeType: string;
    createdAt: number;
    isGif?: boolean;
    isVideo?: boolean;
    width?: number;
    height?: number;
    dataUrl: string;
  }> = [];
  if (catSet.has('wallpapers')) {
    for (const wp of wallpapersRaw) {
      if (wp.blob && wp.blob.size > 0 && wp.blob.size <= 5 * 1024 * 1024) {
        try {
          const dataUrl = await blobToDataUrl(wp.blob);
          exportedWallpapers.push({
            id: wp.id,
            name: wp.name,
            size: wp.size,
            mimeType: wp.mimeType,
            createdAt: wp.createdAt,
            isGif: wp.isGif,
            isVideo: wp.isVideo,
            width: wp.width,
            height: wp.height,
            dataUrl,
          });
        } catch {
          // Skip unreadable wallpaper
        }
      }
    }
  }

  const exportedAt = Date.now();
  saveLastBackupAtSync(exportedAt);

  return JSON.stringify({
    version: 2,
    app: 'Fang of Justice',
    exportedAt,
    categories: Array.from(catSet),
    kv,
    localStorage: localStorageData,
    playlists,
    pdfStates,
    trackMeta,
    folderData: catSet.has('folders')
      ? {
          preferences: folderPrefs,
          folders: Array.isArray(context?.folders) ? context.folders : [],
        }
      : undefined,
    playbackQueue: catSet.has('playlists')
      ? {
          queueIds,
          queuePaths,
          currentTrackId: context?.currentTrackId || null,
          currentTrackPath: currentEntry
            ? {
                id: currentEntry.id,
                relativePath: currentEntry.relativePath,
                folderPath: currentEntry.folderPath,
                fileName: currentEntry.name,
              }
            : null,
        }
      : undefined,
    wallpapers: catSet.has('wallpapers') ? exportedWallpapers : undefined,
  });
}

export function inspectLibraryBackup(jsonText: string): BackupInspectResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid backup file — expected JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid backup format');
  const data = parsed as Record<string, unknown>;
  const version = typeof data.version === 'number' ? data.version : 0;
  if (version !== 1 && version !== 2) throw new Error('Unsupported backup version');

  const kvObj = (data.kv && typeof data.kv === 'object' ? data.kv : {}) as Record<string, unknown>;
  const lsObj = (
    data.localStorage && typeof data.localStorage === 'object' ? data.localStorage : {}
  ) as Record<string, unknown>;
  const rawTrackMeta = Array.isArray(data.trackMeta) ? data.trackMeta : [];
  const rawPlaylists = Array.isArray(data.playlists) ? data.playlists : [];
  const rawPdfStates = Array.isArray(data.pdfStates) ? data.pdfStates : [];
  const rawWallpapers = Array.isArray(data.wallpapers) ? data.wallpapers : [];
  const folderData = (
    data.folderData && typeof data.folderData === 'object' ? data.folderData : {}
  ) as Record<string, unknown>;
  const folderPrefsRaw = (
    folderData.preferences && typeof folderData.preferences === 'object'
      ? folderData.preferences
      : kvObj.folderPrefs && typeof kvObj.folderPrefs === 'object'
      ? kvObj.folderPrefs
      : {}
  ) as Partial<FolderPreferences>;
  const gestureRaw = (
    kvObj.gestureLockSettings && typeof kvObj.gestureLockSettings === 'object'
      ? kvObj.gestureLockSettings
      : {}
  ) as Partial<GestureLockSettings>;

  let playedTracks = 0;
  let totalPlays = 0;
  for (const item of rawTrackMeta) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as TrackRecord;
    const pc = typeof rec.playCount === 'number' ? rec.playCount : 0;
    const lpa = typeof rec.lastPlayedAt === 'number' ? rec.lastPlayedAt : 0;
    if (pc > 0 || lpa > 0) playedTracks++;
    totalPlays += pc;
  }

  let settingsKeys = 0;
  for (const k of BACKUP_SETTINGS_LS_KEYS) {
    if (typeof lsObj[k] === 'string') settingsKeys++;
  }
  if (kvObj.permissions) settingsKeys++;
  if (kvObj.gestureLockSettings) settingsKeys++;

  const foldersList = Array.isArray(folderData.folders) ? folderData.folders : [];
  const pinnedFolders = Array.isArray(folderPrefsRaw.pinnedFolders)
    ? folderPrefsRaw.pinnedFolders.length
    : 0;
  const excludedFolders = Array.isArray(folderPrefsRaw.excludedFolders)
    ? folderPrefsRaw.excludedFolders.length
    : 0;
  const lockedFolders = Array.isArray(gestureRaw.lockedFolderPaths)
    ? gestureRaw.lockedFolderPaths.length
    : 0;

  const playbackQueue = (
    data.playbackQueue && typeof data.playbackQueue === 'object' ? data.playbackQueue : {}
  ) as Record<string, unknown>;
  let queueTracks = Array.isArray(playbackQueue.queueIds) ? playbackQueue.queueIds.length : 0;
  if (queueTracks === 0 && typeof lsObj['symphony_queue_ids_v1'] === 'string') {
    try {
      const qArr = JSON.parse(lsObj['symphony_queue_ids_v1'] as string);
      if (Array.isArray(qArr)) queueTracks = qArr.length;
    } catch {
      // Ignore
    }
  }

  const savedLinks = Array.isArray(kvObj.savedLinks) ? kvObj.savedLinks.length : 0;
  const voiceReaders = Array.isArray(kvObj.customVoiceReaders) ? kvObj.customVoiceReaders.length : 0;
  const wpFoldersCount = Array.isArray(kvObj.wallpaperFolders) ? kvObj.wallpaperFolders.length : 0;

  const availableCategories: Record<BackupCategory, boolean> = {
    settings: settingsKeys > 0,
    playStats:
      rawTrackMeta.length > 0 || BACKUP_PLAY_STATS_LS_KEYS.some((k) => typeof lsObj[k] === 'string'),
    folders:
      foldersList.length > 0 ||
      pinnedFolders > 0 ||
      excludedFolders > 0 ||
      lockedFolders > 0 ||
      wpFoldersCount > 0 ||
      BACKUP_FOLDERS_LS_KEYS.some((k) => typeof lsObj[k] === 'string'),
    playlists: rawPlaylists.length > 0 || queueTracks > 0,
    pdfAndVoice:
      rawPdfStates.length > 0 ||
      savedLinks > 0 ||
      voiceReaders > 0 ||
      Boolean(kvObj.activePdfTheme || kvObj.ttsServerUrl),
    wallpapers: rawWallpapers.length > 0 || Boolean(kvObj.wallpaperConfig),
  };

  return {
    app: typeof data.app === 'string' ? data.app : 'Fang of Justice',
    version,
    exportedAt: typeof data.exportedAt === 'number' ? data.exportedAt : 0,
    rawJson: jsonText,
    counts: {
      settingsKeys,
      playedTracks,
      totalPlays,
      trackRecords: rawTrackMeta.length,
      folders: foldersList.length,
      pinnedFolders,
      excludedFolders,
      lockedFolders,
      playlists: rawPlaylists.length,
      queueTracks,
      pdfStates: rawPdfStates.length,
      savedLinks,
      voiceReaders,
      wallpapers: rawWallpapers.length,
    },
    availableCategories,
  };
}

export async function importLibraryBackup(
  jsonText: string,
  options?: {
    categories?: BackupCategory[];
    mode?: BackupRestoreMode;
    currentEntries?: FileEntry[];
  }
): Promise<BackupRestoreSummary> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid backup file — expected JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid backup format');
  const data = parsed as Record<string, unknown>;
  if (data.version !== 1 && data.version !== 2) throw new Error('Unsupported backup version');

  const cats = new Set<BackupCategory>(options?.categories || ALL_BACKUP_CATEGORIES);
  const mode: BackupRestoreMode = options?.mode || 'merge';
  const matcher = buildLibraryMatcher(options?.currentEntries || []);

  const kvObj = (data.kv && typeof data.kv === 'object' ? data.kv : {}) as Record<string, unknown>;
  const lsObj = (
    data.localStorage && typeof data.localStorage === 'object' ? data.localStorage : {}
  ) as Record<string, unknown>;

  let settingsRestored = 0;
  let foldersRestored = 0;
  let playlistsRestored = 0;
  let tracksRestored = 0;
  let matchedTracks = 0;
  let pdfsRestored = 0;
  let wallpapersRestored = 0;

  if (cats.has('settings')) {
    for (const key of ['permissions']) {
      if (key in kvObj && kvObj[key] !== undefined) {
        await kvSet(key, kvObj[key]);
        settingsRestored++;
      }
    }
    if ('gestureLockSettings' in kvObj && kvObj.gestureLockSettings && typeof kvObj.gestureLockSettings === 'object') {
      const existingGesture = await loadGestureLockSettings();
      const incomingGesture = kvObj.gestureLockSettings as Partial<GestureLockSettings>;
      await kvSet('gestureLockSettings', {
        ...existingGesture,
        ...incomingGesture,
        // Keep existing lockedFolderPaths unless folders category is also selected
        lockedFolderPaths: cats.has('folders')
          ? Array.isArray(incomingGesture.lockedFolderPaths)
            ? incomingGesture.lockedFolderPaths
            : existingGesture.lockedFolderPaths
          : existingGesture.lockedFolderPaths,
      });
      settingsRestored++;
    }
    if (typeof localStorage !== 'undefined') {
      for (const key of BACKUP_SETTINGS_LS_KEYS) {
        const val = lsObj[key];
        if (typeof val === 'string') {
          try {
            localStorage.setItem(key, val);
            settingsRestored++;
          } catch {
            // Ignore quota
          }
        }
      }
    }
  }

  if (cats.has('folders')) {
    const folderData = (
      data.folderData && typeof data.folderData === 'object' ? data.folderData : {}
    ) as Record<string, unknown>;
    const rawPrefs = (
      folderData.preferences && typeof folderData.preferences === 'object'
        ? folderData.preferences
        : kvObj.folderPrefs && typeof kvObj.folderPrefs === 'object'
        ? kvObj.folderPrefs
        : null
    ) as Partial<FolderPreferences> | null;

    if (rawPrefs) {
      const existingPrefs = await loadFolderPreferences();
      const incomingPinned = Array.isArray(rawPrefs.pinnedFolders)
        ? rawPrefs.pinnedFolders.map(normalizeFolderPrefPath).filter(Boolean)
        : [];
      const incomingExcluded = Array.isArray(rawPrefs.excludedFolders)
        ? rawPrefs.excludedFolders.map(normalizeFolderPrefPath).filter(Boolean)
        : [];
      const mergedPrefs: FolderPreferences =
        mode === 'replace'
          ? {
              pinnedFolders: incomingPinned,
              excludedFolders: incomingExcluded,
              lastBrowsePath: rawPrefs.lastBrowsePath
                ? normalizeFolderPrefPath(rawPrefs.lastBrowsePath)
                : '',
            }
          : {
              pinnedFolders: Array.from(new Set([...existingPrefs.pinnedFolders, ...incomingPinned])),
              excludedFolders: Array.from(
                new Set([...existingPrefs.excludedFolders, ...incomingExcluded])
              ),
              lastBrowsePath: rawPrefs.lastBrowsePath
                ? normalizeFolderPrefPath(rawPrefs.lastBrowsePath)
                : existingPrefs.lastBrowsePath,
            };
      await saveFolderPreferences(mergedPrefs);
      foldersRestored += mergedPrefs.pinnedFolders.length + mergedPrefs.excludedFolders.length + 1;
    }

    if (
      'gestureLockSettings' in kvObj &&
      kvObj.gestureLockSettings &&
      typeof kvObj.gestureLockSettings === 'object'
    ) {
      const existingGesture = await loadGestureLockSettings();
      const incomingPaths = Array.isArray(
        (kvObj.gestureLockSettings as Partial<GestureLockSettings>).lockedFolderPaths
      )
        ? ((kvObj.gestureLockSettings as Partial<GestureLockSettings>).lockedFolderPaths as string[])
        : [];
      await kvSet('gestureLockSettings', {
        ...existingGesture,
        lockedFolderPaths:
          mode === 'replace'
            ? incomingPaths
            : Array.from(new Set([...existingGesture.lockedFolderPaths, ...incomingPaths])),
      });
      foldersRestored += incomingPaths.length;
    }

    if ('wallpaperFolders' in kvObj && Array.isArray(kvObj.wallpaperFolders)) {
      if (mode === 'replace') {
        await kvSet('wallpaperFolders', kvObj.wallpaperFolders);
      } else {
        const existingWpFolders = await loadWallpaperFolders();
        const byId = new Map<string, WallpaperFolder>();
        for (const wf of existingWpFolders) byId.set(wf.id, wf);
        for (const wf of kvObj.wallpaperFolders as WallpaperFolder[]) {
          if (wf && typeof wf.id === 'string') byId.set(wf.id, wf);
        }
        await kvSet('wallpaperFolders', Array.from(byId.values()));
      }
      foldersRestored += (kvObj.wallpaperFolders as unknown[]).length;
    }

    if (Array.isArray(folderData.folders)) {
      foldersRestored = Math.max(foldersRestored, folderData.folders.length);
    }

    if (typeof localStorage !== 'undefined') {
      for (const key of BACKUP_FOLDERS_LS_KEYS) {
        if (key === FOLDER_PREFS_LS_KEY) continue;
        const val = lsObj[key];
        if (typeof val === 'string') {
          try {
            localStorage.setItem(key, val);
          } catch {
            // Ignore
          }
        }
      }
    }
  }

  if (cats.has('playStats')) {
    const existingMap = await loadAllTrackRecords();
    if (mode === 'replace') {
      await clearStore(STORES.TRACK_META);
    }
    if (Array.isArray(data.trackMeta)) {
      for (const rawRec of data.trackMeta) {
        if (!rawRec || typeof rawRec !== 'object' || typeof (rawRec as TrackRecord).id !== 'string') {
          continue;
        }
        const typed = rawRec as Omit<TrackRecord, 'coverBlob'> & { coverDataUrl?: string };
        const { coverDataUrl, ...rest } = typed;
        const resolvedId =
          matcher.resolveId(typed.id, typed.relativePath, typed.folderPath, typed.fileName) ||
          typed.id;
        if (matcher.resolveId(typed.id, typed.relativePath, typed.folderPath, typed.fileName)) {
          matchedTracks++;
        }
        const coverBlob = coverDataUrl ? dataUrlToBlobSafe(coverDataUrl) : undefined;
        const existing = mode === 'merge' ? existingMap[resolvedId] || existingMap[typed.id] : undefined;

        const incomingHistory = Array.isArray(typed.playHistory)
          ? typed.playHistory.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0)
          : [];
        const existingHistory = Array.isArray(existing?.playHistory) ? existing.playHistory : [];
        const mergedHistory = Array.from(
          new Set([
            ...existingHistory,
            ...incomingHistory,
            ...(typeof typed.lastPlayedAt === 'number' && typed.lastPlayedAt > 0
              ? [typed.lastPlayedAt]
              : []),
            ...(typeof existing?.lastPlayedAt === 'number' && existing.lastPlayedAt > 0
              ? [existing.lastPlayedAt]
              : []),
          ])
        )
          .sort((a, b) => a - b)
          .slice(-50);

        const existingBookmarks = Array.isArray(existing?.bookmarks) ? existing.bookmarks : [];
        const incomingBookmarks = Array.isArray(typed.bookmarks) ? typed.bookmarks : [];
        const mergedBookmarks = [...existingBookmarks];
        for (const bm of incomingBookmarks) {
          if (
            bm &&
            !mergedBookmarks.some(
              (eb) => Math.abs(eb.timeSec - bm.timeSec) < 1 && eb.label === bm.label
            )
          ) {
            mergedBookmarks.push(bm);
          }
        }

        const restored: TrackRecord = {
          ...existing,
          ...rest,
          id: resolvedId,
          playCount:
            mode === 'merge'
              ? Math.max(existing?.playCount || 0, typeof typed.playCount === 'number' ? typed.playCount : 0)
              : typeof typed.playCount === 'number'
              ? typed.playCount
              : 0,
          lastPlayedAt:
            mode === 'merge'
              ? Math.max(
                  existing?.lastPlayedAt || 0,
                  typeof typed.lastPlayedAt === 'number' ? typed.lastPlayedAt : 0
                )
              : typeof typed.lastPlayedAt === 'number'
              ? typed.lastPlayedAt
              : 0,
          playHistory: mergedHistory.length > 0 ? mergedHistory : undefined,
          addedAt:
            mode === 'merge' && existing?.addedAt
              ? Math.min(existing.addedAt, typeof typed.addedAt === 'number' ? typed.addedAt : existing.addedAt)
              : typeof typed.addedAt === 'number'
              ? typed.addedAt
              : Date.now(),
          isFavorite: mode === 'merge' ? Boolean(existing?.isFavorite || typed.isFavorite) : Boolean(typed.isFavorite),
          resumePositionSec:
            mode === 'merge'
              ? Math.max(existing?.resumePositionSec || 0, typed.resumePositionSec || 0)
              : typed.resumePositionSec || 0,
          completed: mode === 'merge' ? Boolean(existing?.completed || typed.completed) : Boolean(typed.completed),
          bookmarks: mergedBookmarks.length > 0 ? mergedBookmarks : undefined,
          lyrics: existing?.lyrics || typed.lyrics,
          ...(existing?.coverBlob || coverBlob ? { coverBlob: existing?.coverBlob || coverBlob } : {}),
        };
        await putInStore(STORES.TRACK_META, restored);
        tracksRestored++;
      }
    }

    if (typeof localStorage !== 'undefined') {
      for (const key of BACKUP_PLAY_STATS_LS_KEYS) {
        const val = lsObj[key];
        if (typeof val !== 'string') continue;
        try {
          if (mode === 'merge') {
            const prevRaw = localStorage.getItem(key);
            if (prevRaw) {
              const prevObj = JSON.parse(prevRaw);
              const nextObj = JSON.parse(val);
              if (
                prevObj &&
                nextObj &&
                typeof prevObj === 'object' &&
                typeof nextObj === 'object' &&
                !Array.isArray(prevObj)
              ) {
                localStorage.setItem(key, JSON.stringify({ ...prevObj, ...nextObj }));
                continue;
              }
            }
          }
          localStorage.setItem(key, val);
        } catch {
          // Ignore quota error
        }
      }
    }
  }

  if (cats.has('playlists')) {
    if (mode === 'replace') {
      await clearStore(STORES.PLAYLISTS);
    }
    const existingPlaylists = mode === 'merge' ? await loadPlaylists() : [];
    const existingMap = new Map<string, Playlist>();
    for (const ep of existingPlaylists) existingMap.set(ep.id, ep);

    if (Array.isArray(data.playlists)) {
      for (const rawPl of data.playlists) {
        if (
          !rawPl ||
          typeof rawPl !== 'object' ||
          typeof (rawPl as Playlist).id !== 'string' ||
          typeof (rawPl as Playlist).name !== 'string' ||
          !Array.isArray((rawPl as Playlist).trackIds)
        ) {
          continue;
        }
        const typedPl = rawPl as Playlist & {
          trackPaths?: Array<{
            id: string;
            relativePath?: string;
            folderPath?: string;
            fileName?: string;
          }>;
        };
        const pathById = new Map<
          string,
          { relativePath?: string; folderPath?: string; fileName?: string }
        >();
        if (Array.isArray(typedPl.trackPaths)) {
          for (const tp of typedPl.trackPaths) {
            if (tp && typeof tp.id === 'string') pathById.set(tp.id, tp);
          }
        }
        const mappedIds = typedPl.trackIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => {
            const pInfo = pathById.get(id);
            return (
              matcher.resolveId(id, pInfo?.relativePath, pInfo?.folderPath, pInfo?.fileName) || id
            );
          });
        const existingPl = existingMap.get(typedPl.id);
        const finalIds =
          mode === 'merge' && existingPl
            ? Array.from(new Set([...existingPl.trackIds, ...mappedIds]))
            : Array.from(new Set(mappedIds));
        const { trackPaths: _omit, ...cleanFields } = typedPl;
        await putInStore(STORES.PLAYLISTS, {
          ...cleanFields,
          trackIds: finalIds,
        });
        playlistsRestored++;
      }
    }

    if (typeof localStorage !== 'undefined') {
      const playbackQueue = (
        data.playbackQueue && typeof data.playbackQueue === 'object' ? data.playbackQueue : null
      ) as {
        queueIds?: unknown;
        queuePaths?: Array<{ id: string; relativePath?: string; folderPath?: string; fileName?: string }>;
        currentTrackId?: string | null;
        currentTrackPath?: { id: string; relativePath?: string; folderPath?: string; fileName?: string } | null;
      } | null;

      if (playbackQueue && Array.isArray(playbackQueue.queueIds)) {
        const qpMap = new Map<
          string,
          { relativePath?: string; folderPath?: string; fileName?: string }
        >();
        for (const qp of playbackQueue.queuePaths || []) {
          if (qp && typeof qp.id === 'string') qpMap.set(qp.id, qp);
        }
        const remappedQueue = playbackQueue.queueIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => {
            const info = qpMap.get(id);
            return matcher.resolveId(id, info?.relativePath, info?.folderPath, info?.fileName) || id;
          });
        try {
          localStorage.setItem('symphony_queue_ids_v1', JSON.stringify(remappedQueue.slice(0, 500)));
        } catch {
          // Ignore
        }
      } else if (typeof lsObj['symphony_queue_ids_v1'] === 'string') {
        try {
          localStorage.setItem('symphony_queue_ids_v1', lsObj['symphony_queue_ids_v1']);
        } catch {
          // Ignore
        }
      }

      if (playbackQueue?.currentTrackId) {
        const curInfo = playbackQueue.currentTrackPath;
        const resolvedCur =
          matcher.resolveId(
            playbackQueue.currentTrackId,
            curInfo?.relativePath,
            curInfo?.folderPath,
            curInfo?.fileName
          ) || playbackQueue.currentTrackId;
        try {
          localStorage.setItem('symphony_last_track_id_v1', resolvedCur);
        } catch {
          // Ignore
        }
      } else if (typeof lsObj['symphony_last_track_id_v1'] === 'string') {
        try {
          localStorage.setItem('symphony_last_track_id_v1', lsObj['symphony_last_track_id_v1']);
        } catch {
          // Ignore
        }
      }
    }
  }

  if (cats.has('pdfAndVoice')) {
    if (mode === 'replace') {
      await clearStore(STORES.PDF_STATES);
    }
    for (const key of [
      'activePdfTheme',
      'savedLinks',
      'customVoiceReaders',
      'activeVoiceReaderId',
      'ttsServerUrl',
    ]) {
      if (key in kvObj && kvObj[key] !== undefined) {
        await kvSet(
          key,
          key === 'activePdfTheme' && typeof kvObj[key] === 'string'
            ? normalizePdfThemeId(kvObj[key])
            : kvObj[key]
        );
      }
    }
    if (Array.isArray(data.pdfStates)) {
      for (const pdf of data.pdfStates) {
        if (pdf && typeof pdf === 'object' && typeof (pdf as PdfDocState).id === 'string') {
          await putInStore(STORES.PDF_STATES, pdf);
          pdfsRestored++;
        }
      }
    }
    if (typeof localStorage !== 'undefined') {
      for (const key of BACKUP_VOICE_LS_KEYS) {
        const val = lsObj[key];
        if (typeof val === 'string') {
          try {
            localStorage.setItem(key, val);
          } catch {
            // Ignore
          }
        }
      }
    }
  }

  if (cats.has('wallpapers')) {
    if ('wallpaperConfig' in kvObj && kvObj.wallpaperConfig !== undefined) {
      await kvSet('wallpaperConfig', kvObj.wallpaperConfig);
    }
    if ('wallpaperFolders' in kvObj && kvObj.wallpaperFolders !== undefined) {
      await kvSet('wallpaperFolders', kvObj.wallpaperFolders);
    }
    if (Array.isArray(data.wallpapers)) {
      if (mode === 'replace') {
        await clearStore(STORES.WALLPAPERS);
      }
      for (const rawWp of data.wallpapers) {
        if (!rawWp || typeof rawWp !== 'object') continue;
        const wp = rawWp as {
          id?: string;
          name?: string;
          size?: number;
          mimeType?: string;
          createdAt?: number;
          isGif?: boolean;
          isVideo?: boolean;
          width?: number;
          height?: number;
          dataUrl?: string;
        };
        if (typeof wp.id !== 'string' || typeof wp.name !== 'string' || !wp.dataUrl) continue;
        const blob = dataUrlToBlobSafe(wp.dataUrl, true);
        if (!blob) continue;
        await putInStore<WallpaperItem>(STORES.WALLPAPERS, {
          id: wp.id,
          name: wp.name,
          size: wp.size || blob.size,
          mimeType: wp.mimeType || blob.type,
          blob,
          createdAt: wp.createdAt || Date.now(),
          isGif: wp.isGif,
          isVideo: wp.isVideo,
          width: wp.width,
          height: wp.height,
        });
        wallpapersRestored++;
      }
    }
  }

  return {
    playlistsRestored,
    tracksRestored,
    matchedTracks,
    pdfsRestored,
    foldersRestored,
    settingsRestored,
    wallpapersRestored,
  };
}
