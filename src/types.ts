export type WorkspaceTab = 'audio' | 'pdf' | 'files' | 'wallpapers';

export type FileCategory = 'audio' | 'pdf' | 'image' | 'video' | 'other';

export interface FileEntry {
  id: string;
  name: string;
  relativePath: string;
  folderPath: string;
  size: number;
  lastModified: number;
  mimeType: string;
  category: FileCategory;
  extension: string;
  handle?: FileSystemFileHandle;
  parentHandle?: FileSystemDirectoryHandle;
  file?: File;
  nativeUrl?: string;
  nativePath?: string;
  videoWidth?: number;
  videoHeight?: number;
  durationSec?: number;
  is4k?: boolean;
}

export interface FolderGroup {
  folderPath: string;
  folderName: string;
  entries: FileEntry[];
}

export interface AudiobookBookmark {
  id: string;
  timeSec: number;
  label: string;
  createdAt: number;
}

export interface TrackRecord {
  id: string;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  duration?: number;
  hasCustomCover?: boolean;
  coverBlob?: Blob;
  playCount?: number;
  lastPlayedAt?: number;
  addedAt?: number;
  isFavorite?: boolean;
  resumePositionSec?: number;
  completed?: boolean;
  bookmarks?: AudiobookBookmark[];
  videoWidth?: number;
  videoHeight?: number;
  importedAt?: number;
  originalFileDate?: number;
  metaParserVersion?: number;
  isAudiobook?: boolean;
  lyrics?: string;
  playHistory?: number[];
  relativePath?: string;
  folderPath?: string;
  fileName?: string;
}

export interface TrackMetadata {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year?: number;
  duration: number;
  hasCustomCover: boolean;
  coverUrl?: string;
  coverBlob?: Blob;
  playCount: number;
  lastPlayedAt: number;
  addedAt: number;
  isFavorite: boolean;
  resumePositionSec: number;
  completed: boolean;
  bookmarks: AudiobookBookmark[];
  videoWidth?: number;
  videoHeight?: number;
  importedAt?: number;
  isAudiobook: boolean;
  lyrics?: string;
  playHistory?: number[];
}

export interface FolderPreferences {
  pinnedFolders: string[];
  excludedFolders: string[];
  lastBrowsePath?: string;
}

export type BackupCategory =
  | 'settings'
  | 'playStats'
  | 'folders'
  | 'playlists'
  | 'pdfAndVoice'
  | 'wallpapers';

export type BackupRestoreMode = 'merge' | 'replace';

export interface BackupInspectResult {
  app: string;
  version: number;
  exportedAt: number;
  rawJson: string;
  counts: {
    settingsKeys: number;
    playedTracks: number;
    totalPlays: number;
    trackRecords: number;
    folders: number;
    pinnedFolders: number;
    excludedFolders: number;
    lockedFolders: number;
    playlists: number;
    queueTracks: number;
    pdfStates: number;
    savedLinks: number;
    voiceReaders: number;
    wallpapers: number;
  };
  availableCategories: Record<BackupCategory, boolean>;
}

export interface BackupRestoreSummary {
  playlistsRestored: number;
  tracksRestored: number;
  matchedTracks: number;
  pdfsRestored: number;
  foldersRestored: number;
  settingsRestored: number;
  wallpapersRestored: number;
}

export interface SmartPlaylistRule {
  groupBy: 'artist' | 'album' | 'genre' | 'year' | 'folder' | 'favorites' | 'recent' | 'recent-added';
  value: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  isSmart?: boolean;
  smartRule?: SmartPlaylistRule;
  isAudiobookPlaylist?: boolean;
}

export interface WallpaperItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  blob: Blob;
  createdAt: number;
  isGif?: boolean;
  isVideo?: boolean;
  width?: number;
  height?: number;
}

export interface WallpaperFolder {
  id: string;
  name: string;
  wallpaperIds: string[];
  createdAt: number;
}

export interface PlaylistWallpaperRule {
  id: string;
  playlistId: string;
  folderId: string;
  intervalMinutes: number;
  order: 'sequential' | 'shuffle';
  enabled: boolean;
  lastRotatedAt?: number;
}

export interface WallpaperConfig {
  activeWallpaperId: string | null;
  scope: 'global' | 'audio' | 'pdf' | 'off';
  dimOpacity: number;
  blurPx: number;
  fit: 'cover' | 'contain';
  source: 'wallpaper' | 'song' | 'current-song' | 'pinned-song';
  songTrackId: string | null;
  activeFolderId?: string | null;
  rotationEnabled?: boolean;
  rotationIntervalMinutes?: number;
  rotationOrder?: 'sequential' | 'shuffle';
  rotationLastChangedAt?: number;
  selectedPlaylistId?: string | null;
  playlistRules?: PlaylistWallpaperRule[];
}

export interface ArtworkPalette {
  bg: string;
  bgSecondary: string;
  miniBg: string;
  isLight: boolean;
  text: string;
  mutedText: string;
  subtleBorder: string;
  trackBg: string;
  trackFill: string;
  pillBg: string;
}

export interface WallpaperPalette extends ArtworkPalette {
  headerBg: string;
  navBg: string;
  accent: string;
  accentLight: string;
  accentGradientFrom: string;
  accentGradientTo: string;
  accentContrastText: string;
  accentSoftBg: string;
  accentRowBg: string;
  accentBorder: string;
}

export type PdfThemeId =
  | 'vinland-saga'
  | 'dune'
  | 'berserk'
  | 'ben-10'
  | 'gotham'
  | 'justice-league'
  | 'avengers'
  | 'medieval'
  | 'dnd'
  | 'magical-forest'
  | 'blade-runner'
  | 'harry-potter'
  | 'cyberpunk-2077'
  | 'maze-runner'
  | 'ghost-in-the-shell'
  | 'neo-evangelion'
  | 'dc-absolute'
  | 'green-lanterns'
  | 'avatar'
  | 'castlevania'
  | 'steampunk'
  | 'arcane'
  | 'ready-player-one'
  | 'anime'
  | 'dc'
  | 'marvel'
  | 'twd'
  | 'space';

export interface PdfThemePreset {
  id: PdfThemeId;
  label: string;
  emblem: string;
  subtitle: string;
  bgClass: string;
  surfaceClass: string;
  borderClass: string;
  accentColor: string;
  glowColor: string;
  textColor: string;
  canvasFilter: string;
  pageBorder: string;
  headerBadge: string;
  ambientKind: string;
  isParchmentStyle?: boolean;
  isHologramStyle?: boolean;
  aiPrompt: string;
}

export interface PdfBookmark {
  id?: string;
  page: number;
  label: string;
  createdAt: number;
}

export interface PdfDocState {
  id: string;
  starred: boolean;
  lastOpenedAt: number;
  lastLeftAt?: number;
  addedAt?: number;
  currentPage: number;
  totalPages: number;
  zoom: number;
  thumbnailUrl?: string;
  bookmarks?: PdfBookmark[];
  scrollRatio?: number;
  readingMode?: 'single' | 'two-page' | 'continuous' | 'parchment' | 'page-flip' | 'book' | 'hologram';
  voicePositionSec?: number;
  readingDurationSec?: number;
  author?: string;
  year?: number;
  tags?: string[];
  summaryNotes?: string;
}

export type SavedLinkCategory = 'reference' | 'pdf-source' | 'study' | 'voice-ai' | 'other';

export interface SavedLink {
  id: string;
  title: string;
  url: string;
  category: SavedLinkCategory;
  linkedPdfId?: string;
  notes?: string;
  createdAt: number;
}

export type AiVoiceEngine = 'gemini-tts' | 'device-tts' | 'custom-url';

export interface VoiceReaderProfile {
  id: string;
  name: string;
  engine: AiVoiceEngine;
  voiceName: string;
  stylePrompt: string;
  rate: number;
  language: string;
  customEndpointUrl?: string;
  notes?: string;
  isBuiltIn: boolean;
  createdAt: number;
}

export interface GestureLockSettings {
  enabled: boolean;
  patternHash: string;
  patternSalt: string;
  patternLength: number;
  lockPdfReader: boolean;
  lockSensitiveFolders: boolean;
  lockedFolderPaths: string[];
  autoLockMinutes: number;
}

export interface PermissionsState {
  musicAndAudio: boolean;
  photosAndVideos: boolean;
  allFilesAccess: boolean;
  realTimeSyncEnabled: boolean;
  displayOverOtherApps: boolean;
}

export type SortField = 'folder' | 'alpha' | 'dateAdded' | 'year' | 'size' | 'plays';
export type SortDirection = 'asc' | 'desc';

export interface SortState {
  field: SortField;
  direction: SortDirection;
}

export type DecoderChoice = 'system' | 'ffmpeg' | 'hybrid';
export type EqualizerSource = 'builtin' | 'system';

export interface EqualizerConfig {
  enabled: boolean;
  preset: string;
  preampDb: number;
  bandsDb: number[];
  bassBoost: number;
  virtualizer: number;
}

export type ScreenOffBehavior = 'pause-inactive' | 'pause-always' | 'keep-playing';

export interface AudioEngineSettings {
  playbackSpeed: number;
  pitchSemitones: number;
  preservePitch: boolean;
  audioFocusLevel: 1 | 2 | 3 | 4;
  gaplessPlayback: boolean;
  fadeInEnabled: boolean;
  fadeInMs: number;
  fadeOutEnabled: boolean;
  fadeOutMs: number;
  decoder: DecoderChoice;
  equalizerToUse: EqualizerSource;
  equalizer: EqualizerConfig;
  disallowPlayAtZeroVolume: boolean;
  pauseWhenMuted: boolean;
  resumeWhenUnmuted: boolean;
  screenOffBehavior?: ScreenOffBehavior;
}

export interface AmbientAudioConfig {
  enabled: boolean;
  trackId: string | null;
  volume: number;
  loop: boolean;
  playbackRate: number;
  playMode: 'with-audiobook' | 'while-playing' | 'always';
}

export interface FallbackFileRecord {
  id: string;
  name: string;
  relativePath: string;
  folderPath: string;
  size: number;
  lastModified: number;
  mimeType: string;
  blob: Blob;
}

export interface CachedLibrarySnapshot {
  entries: FileEntry[];
  folders: string[];
  source: 'native' | 'fs';
  rootName?: string;
  updatedAt: number;
}

export interface LyricLine {
  timeSec: number | null;
  text: string;
}

export interface ParsedLyrics {
  hasTimestamps: boolean;
  lines: LyricLine[];
  rawText: string;
}

export interface SubtitleCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface SubtitleTrack {
  id: string;
  videoId?: string;
  label: string;
  fileName: string;
  rawText: string;
  format?: 'srt' | 'vtt' | 'ass';
  createdAt?: number;
  cues?: SubtitleCue[];
}

export interface VideoBookmark {
  id: string;
  videoId: string;
  timeSec: number;
  label: string;
  createdAt: number;
}

export interface VideoPlaybackProgress {
  videoId: string;
  currentTime: number;
  duration: number;
  updatedAt: number;
}
