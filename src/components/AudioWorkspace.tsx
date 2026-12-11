import { useSmartPick } from "../hooks/useSmartPick";
import { DEFAULT_ARTWORK_PALETTE, DEFAULT_PLAYER_THEME, extractArtworkPalette } from "../lib/artworkPalette";
import { DEFAULT_AUDIO_ENGINE_SETTINGS } from "../lib/audioDsp";
import { AUDIO_FILE_ACCEPT, VIDEO_FILE_ACCEPT, formatBytes, formatDuration, resolveEntryFile } from "../lib/fileSystem";
import { parseAudioFileTags } from "../lib/id3";
import { findActiveLyricIndex, parseLyricsText } from "../lib/lyrics";
import { compareNatural, formatShortAddedDate, loadSortState, resolveAudioYear, saveSortState, sortLibraryItems } from "../lib/sorting";
import { loadVideoProgressMapSync } from "../lib/storage";
import { AudioSettingsModal } from "./AudioSettingsModal";
import { LiveLyricsView } from "./LiveLyricsView";
import { PWAInstallButton } from "./PWAInstallButton";
import { PdfLinksPanel } from "./PdfLinksPanel";
import { SortControl } from "./SortControl";
import { SteadyScrubber } from "./SteadyScrubber";
import { VideoPlayerModal } from "./VideoPlayerModal";
import { AlignCenter, ArchiveRestore, ArrowDown, ArrowLeft, ArrowUp, Ban, BookOpen, Bookmark, BookmarkCheck, BookmarkPlus, Check, ChevronDown, ChevronRight, Clock, Disc3, Download, Ellipsis, EllipsisVertical, Eye, EyeOff, FastForward, FileCode2, FileText, Film, Flame, Folder, FolderOpen, Heart, History, Link2, ListChecks, ListMusic, ListPlus, Lock, LockOpen, Maximize2, Minimize2, Monitor, Music, Pause, PenLine, Pin, Play, Plus, RefreshCw, Repeat, Rewind, RotateCcw, RotateCw, Search, Settings, ShieldCheck, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Smartphone, Sparkles, Tag, Timer, Trash2, Upload, User, Volume2, Wallpaper, X } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { PointerEvent as ReactPointerEvent, ReactNode, TouchEvent as ReactTouchEvent } from "react";
import type { DeviceDimension, DeviceLayoutMode } from "../hooks/useDeviceDimension";
import type { AmbientAudioConfig, ArtworkPalette, AudioEngineSettings, FileEntry, FolderPreferences, Playlist, SavedLink, SmartPlaylistRule, SortState, TrackMetadata, WallpaperConfig, WallpaperFolder, WallpaperPalette, WorkspaceTab } from "../types";
import type { AudioSettingsSubView } from "./AudioSettingsModal";

type AudioSubTab = "videos" | "songs" | "audiobooks" | "recent" | "library" | "folders" | "artists" | "albums" | "queue" | "search";
type LibraryFilter = "all" | "favorites" | "recent-added" | "recent-played" | "most-played" | "not-played" | null;
type SmartGroupBy = "artist" | "album" | "genre";
type RepeatMode = "off" | "all" | "one";
interface SmartGroupSummary {
	key: string;
	label: string;
	isUnknown: boolean;
	groupBy: SmartGroupBy;
	entries: FileEntry[];
	coverUrl?: string;
	totalDuration: number;
	savedPlaylist?: Playlist;
}
interface FolderSubfolderItem {
	fullPath: string;
	name: string;
	songs: FileEntry[];
	durationSec: number;
	isPinned: boolean;
	isExcluded: boolean;
}

const PAGER_TABS: AudioSubTab[] = [
	"videos",
	"songs",
	"audiobooks",
	"recent",
	"library",
	"folders",
	"artists",
	"albums",
	"queue"
];
const AUDIOBOOK_SPEEDS = [
	.85,
	1,
	1.25,
	1.5,
	1.75,
	2
];
const formatPlayedAgo = (ms: number): string => {
	if (!ms || ms <= 0) return "";
	const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1e3));
	if (diffSec < 60) return "Just now";
	if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
	if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
	if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
	try {
		return new Date(ms).toLocaleDateString("en-US", {
			month: "short",
			day: "numeric"
		});
	} catch {
		return "";
	}
};
interface SongRowProps {
	entry: FileEntry;
	meta: TrackMetadata;
	listIds: string[];
	isActive: boolean;
	isRowPlaying: boolean;
	pickMode: boolean;
	isPicked: boolean;
	accentLight: string;
	accentGradientFrom: string;
	accentGradientTo: string;
	accentBorder: string;
	accentSoftBg: string;
	accentRowBg: string;
	accentContrastText: string;
	wallpaperActive: boolean;
	ignoreTrackArt: boolean;
	showPlayedAt: boolean;
	secondaryCue: string;
	onRowTap: (entryId: string, isActive: boolean, listIds: string[]) => void;
	onOpenOptions: (entry: FileEntry) => void;
	onTogglePick: (id: string) => void;
	onRailTouchStart: (id: string, e: ReactTouchEvent<HTMLElement>) => void;
	onRailMouseDown: (id: string, e: React.MouseEvent<HTMLElement>) => void;
	onRowTouchStart: (id: string, e: ReactTouchEvent<HTMLElement>) => void;
	onRowTouchEnd: () => void;
}
const SongRow = memo(({ entry, meta, listIds, isActive, isRowPlaying, pickMode, isPicked, accentLight, accentGradientFrom, accentGradientTo, accentBorder, accentSoftBg, accentRowBg, accentContrastText, wallpaperActive, ignoreTrackArt, showPlayedAt, secondaryCue, onRowTap, onOpenOptions, onTogglePick, onRailTouchStart, onRailMouseDown, onRowTouchStart, onRowTouchEnd }: SongRowProps) => {
	const playedAgo = showPlayedAt && meta.lastPlayedAt > 0 ? formatPlayedAgo(meta.lastPlayedAt) : "";
	return <div data-pick-id={entry.id} onTouchStart={(e) => onRowTouchStart(entry.id, e)} onTouchEnd={onRowTouchEnd} onTouchCancel={onRowTouchEnd} className={`lightweight-row flex min-h-[64px] items-center gap-2.5 px-3 py-2 transition-colors ${pickMode ? "select-none" : ""} ${isPicked || isActive ? "" : wallpaperActive ? "hover:bg-white/10" : "hover:bg-zinc-900/60"}`} style={isPicked ? { backgroundColor: accentSoftBg } : isActive ? { backgroundColor: accentRowBg } : undefined}>
  {pickMode && <div data-pick-rail="true" role="checkbox" aria-checked={isPicked} aria-label={`Select ${meta.title}`} onTouchStart={(e) => onRailTouchStart(entry.id, e)} onMouseDown={(e) => onRailMouseDown(entry.id, e)} onClick={(e) => {
					e.stopPropagation();
					onTogglePick(entry.id);
				}} style={{ touchAction: "none" }} className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl">
    <span className="flex h-6 w-6 items-center justify-center rounded-lg border transition-colors" style={isPicked ? {
						backgroundColor: accentLight,
						borderColor: accentLight,
						color: accentContrastText
					} : {
						borderColor: "rgba(255,255,255,0.28)",
						backgroundColor: "rgba(0,0,0,0.35)"
					}}>
      {isPicked && <Check className="h-4 w-4 stroke-[3]" />}
    </span>
  </div>}
  <button type="button" onClick={() => onRowTap(entry.id, isActive, listIds)} className={`flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none ${pickMode ? "" : "pl-1"}`}>
    <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900/80 shadow-sm">
      {!ignoreTrackArt && meta.coverUrl ? <img src={meta.coverUrl} alt={meta.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className={`h-5 w-5 ${isActive ? "opacity-30" : "text-zinc-500"}`} style={isActive ? { color: accentLight } : undefined} />}
      {isActive && <span aria-hidden="true" className="absolute inset-0 flex items-end justify-center gap-[3px] bg-black/45 pb-2.5">
        <span className={`w-[3px] rounded-full ${isRowPlaying ? "h-4 eq-bar-1" : "h-2 opacity-80"}`} style={{ backgroundColor: accentLight }} />
        <span className={`w-[3px] rounded-full ${isRowPlaying ? "h-5 eq-bar-2" : "h-3.5 opacity-80"}`} style={{ backgroundColor: accentGradientFrom }} />
        <span className={`w-[3px] rounded-full ${isRowPlaying ? "h-3.5 eq-bar-3" : "h-1.5 opacity-80"}`} style={{ backgroundColor: accentGradientTo }} />
      </span>}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <p className={`truncate text-[15px] font-semibold ${isActive || isPicked ? "" : "text-white"}`} style={isActive || isPicked ? { color: accentLight } : undefined}>
          {meta.title}
        </p>
        {Boolean(meta.isAudiobook) && <span className="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider" style={{
								borderColor: accentBorder,
								backgroundColor: accentSoftBg,
								color: accentLight
							}}>Audiobook</span>}
      </div>
      <p className="truncate text-xs text-zinc-300/80">
        {meta.artist}
        {meta.album ? ` · ${meta.album}` : ""}
        {meta.genre ? ` · ${meta.genre}` : ""}
      </p>
    </div>
  </button>
  <div className="shrink-0 text-right">
    {playedAgo ? <>
      <p className="font-mono text-[11px] font-medium tabular-nums" style={{ color: accentLight }}>
        {playedAgo}
      </p>
      <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
        {meta.playCount > 0 ? `${meta.playCount}×` : ""}
        {meta.playCount > 0 && meta.duration > 0 ? " · " : ""}
        {meta.duration > 0 ? formatDuration(meta.duration) : ""}
      </p>
    </> : secondaryCue ? <>
      <p className="font-mono text-[11px] font-medium tabular-nums" style={{ color: accentLight }}>
        {secondaryCue}
      </p>
      <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
        {meta.duration > 0 ? formatDuration(meta.duration) : entry.extension.toUpperCase()}
      </p>
    </> : <>
      {(meta.addedAt > 0 || entry.lastModified > 0) && <p className="font-mono text-[11px] font-medium tabular-nums" style={{ color: accentLight }}>
        {formatShortAddedDate(meta.addedAt || entry.lastModified)}
      </p>}
      <p className="font-mono text-[11px] text-zinc-300/85 tabular-nums">
        {meta.duration > 0 ? formatDuration(meta.duration) : entry.extension.toUpperCase()}
      </p>
    </>}
  </div>
  {!pickMode && <button type="button" data-no-longpress="true" onClick={() => onOpenOptions(entry)} aria-label={`Options for ${meta.title}`} className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 hover:text-white">
    <Ellipsis className="h-5 w-5" />
  </button>}
</div>;
});
SongRow.displayName = "SongRow";
export interface AudioWorkspaceProps {
	audioEntries: FileEntry[];
	videoEntries: FileEntry[];
	videoMetaMap?: Record<string, TrackMetadata>;
	subtitleEntries?: FileEntry[];
	lyricEntries?: FileEntry[];
	pdfEntries: FileEntry[];
	savedLinks: SavedLink[];
	folders: string[];
	trackMetaMap: Record<string, TrackMetadata>;
	playlists: Playlist[];
	activePlaylistId?: string | null;
	wallpaperFolders?: WallpaperFolder[];
	onRotateWallpaperNow?: () => void;
	queueIds: string[];
	currentTrackId: string | null;
	isPlaying: boolean;
	currentTime: number;
	duration: number;
	shuffle: boolean;
	repeatMode: RepeatMode;
	volume: number;
	hasLiveFolder: boolean;
	wallpaperActive: boolean;
	wallpaperPalette?: WallpaperPalette | null;
	onOpenPermissions: () => void;
	onScanPhoneSongs: (onFallbackFolderTrigger?: () => void) => void | Promise<void>;
	onScanFallbackDirectory: (files: FileList) => void | Promise<void>;
	scanningPhone?: boolean;
	libraryHydrating?: boolean;
	onOpenWorkspace: (ws: WorkspaceTab) => void;
	onSaveLink: (item: SavedLink) => void;
	onDeleteLink: (id: string) => void;
	onOpenPdf: (entry: FileEntry) => void;
	onPauseAudio: () => void;
	onPlayTrack: (trackId: string, queueListIds?: string[], options?: { restart?: boolean; startAtSec?: number; playlistId?: string | null }) => void;
	audiobookSpeed: number;
	onChangeAudiobookSpeed: (speed: number) => void;
	onResetAudiobookProgress: (trackId: string) => void;
	onAddAudiobookBookmark: (trackId: string, timeSec: number, label?: string) => void;
	onDeleteAudiobookBookmark: (trackId: string, bookmarkId: string) => void;
	onUploadAudioFiles: (files: FileList, targetFolder?: string, options?: { allowVideos?: boolean; markAsAudiobook?: boolean }) => void | Promise<void>;
	onSetTracksAudiobook?: (trackIds: string[], isAudiobook: boolean) => void | Promise<void>;
	wallpaperConfig?: WallpaperConfig;
	onUpdateWallpaperConfig?: (next: WallpaperConfig) => void;
	onSetSongAsBackground?: (trackId: string) => void;
	ambientAudioConfig?: AmbientAudioConfig;
	isAmbientPlaying?: boolean;
	onUpdateAmbientAudioConfig?: (next: AmbientAudioConfig) => void;
	onSetSongAsAmbience?: (trackId: string) => void;
	onTogglePlayPause: () => void;
	onPrevTrack: () => void;
	onNextTrack: () => void;
	onSeek: (sec: number) => void;
	onToggleShuffle: () => void;
	onCycleRepeat: () => void;
	onChangeVolume: (vol: number) => void;
	onToggleFavorite: (trackId: string) => void;
	onAddToQueue: (id: string, playNext: boolean) => void;
	onAddTracksToQueue?: (ids: string[]) => void;
	onRemoveFromQueue: (idx: number) => void;
	onMoveQueueItem: (from: number, to: number) => void;
	onClearQueue: () => void;
	onOpenArtworkEditor: (entry: FileEntry) => void;
	onSaveTrackLyrics?: (id: string, lyrics: string) => Promise<{ wroteToStorage?: boolean } | void> | { wroteToStorage?: boolean } | void;
	autoAudiobookMinMinutes?: number;
	onChangeAutoAudiobookMin?: (mins: number) => void;
	onSweepLongTracksToAudiobooks?: (mins?: number) => void;
	onCreatePlaylist: (name: string, options?: { isAudiobookPlaylist?: boolean }) => void;
	onCreatePlaylistWithTracks?: (name: string, ids: string[], options?: { isAudiobookPlaylist?: boolean }) => void;
	onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
	onAddTracksToPlaylist?: (playlistId: string, trackIds: string[]) => void;
	onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
	onDeletePlaylist: (id: string) => void;
	onSaveSmartPlaylists: (items: Array<{ name: string; trackIds: string[]; smartRule: SmartPlaylistRule }>) => void;
	sleepTimerRemainingSec: number | null;
	onStartSleepTimer: (mins: number) => void;
	onExtendSleepTimer: (extraMinutes: number) => void;
	onCancelSleepTimer: () => void;
	onClearRecentlyPlayed: () => void;
	onDeleteFile: (entry: FileEntry) => void | Promise<void>;
	onDeleteFiles?: (entries: FileEntry[]) => void | Promise<void>;
	onRescanOriginalMetadata: () => void;
	gestureLockEnabled: boolean;
	onOpenGestureSecurity: () => void;
	onExportStandaloneHtml: () => void;
	deviceDimension?: DeviceDimension;
	deviceLayoutMode?: DeviceLayoutMode;
	onChangeDeviceLayoutMode?: (mode: DeviceLayoutMode) => void;
	audioSettings?: AudioEngineSettings;
	onUpdateAudioSettings?: (next: AudioEngineSettings) => void;
	folderPrefs?: FolderPreferences;
	onTogglePinFolder?: (folderPath: string) => void;
	onToggleExcludeFolder?: (folderPath: string) => void;
	onOpenBackupRestore?: (tab?: "backup" | "restore") => void;
	onShowToast?: (msg: string) => void;
}
export const AudioWorkspace = ({ audioEntries, videoEntries, videoMetaMap = {}, subtitleEntries = [], lyricEntries = [], pdfEntries, savedLinks, folders: _folders, trackMetaMap, playlists, activePlaylistId = null, wallpaperFolders = [], onRotateWallpaperNow, queueIds, currentTrackId, isPlaying, currentTime, duration, shuffle, repeatMode, volume, hasLiveFolder, wallpaperActive, wallpaperPalette = null, onOpenPermissions, onScanPhoneSongs, onScanFallbackDirectory, scanningPhone = false, libraryHydrating = false, onOpenWorkspace, onSaveLink, onDeleteLink, onOpenPdf, onPauseAudio, onPlayTrack, audiobookSpeed, onChangeAudiobookSpeed, onResetAudiobookProgress, onAddAudiobookBookmark, onDeleteAudiobookBookmark, onUploadAudioFiles, onSetTracksAudiobook, wallpaperConfig, onUpdateWallpaperConfig, onSetSongAsBackground, ambientAudioConfig, isAmbientPlaying = false, onUpdateAmbientAudioConfig, onSetSongAsAmbience, onTogglePlayPause, onPrevTrack, onNextTrack, onSeek, onToggleShuffle, onCycleRepeat, onChangeVolume, onToggleFavorite, onAddToQueue, onAddTracksToQueue, onRemoveFromQueue, onMoveQueueItem, onClearQueue, onOpenArtworkEditor, onSaveTrackLyrics, autoAudiobookMinMinutes = 40, onChangeAutoAudiobookMin, onSweepLongTracksToAudiobooks, onCreatePlaylist, onCreatePlaylistWithTracks, onAddTrackToPlaylist, onAddTracksToPlaylist, onRemoveTrackFromPlaylist, onDeletePlaylist, onSaveSmartPlaylists, sleepTimerRemainingSec, onStartSleepTimer, onExtendSleepTimer, onCancelSleepTimer, onClearRecentlyPlayed, onDeleteFile, onDeleteFiles, onRescanOriginalMetadata, gestureLockEnabled, onOpenGestureSecurity, onExportStandaloneHtml, deviceDimension = "android", deviceLayoutMode = "auto", onChangeDeviceLayoutMode, audioSettings = DEFAULT_AUDIO_ENGINE_SETTINGS, onUpdateAudioSettings, folderPrefs, onTogglePinFolder, onToggleExcludeFolder, onOpenBackupRestore, onShowToast }: AudioWorkspaceProps) => {
	var _currentMeta$lyrics, _currentMeta$lyrics2, _currentMeta$bookmark, _currentMeta$bookmark2, _getMeta$lyrics, _playlists$find3;
	const isPcLayout = deviceDimension === "pc";
	const [subTab, setSubTab] = useState<AudioSubTab>("songs");
	const [activeFilter, setActiveFilter] = useState<LibraryFilter>(null);
	const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
	const [folderBrowsePath, setFolderBrowsePath] = useState("");
	const [folderListSearch, setFolderListSearch] = useState("");
	const [folderMenuOpen, setFolderMenuOpen] = useState(false);
	const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
	const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);
	const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
	const [smartGroupBy, setSmartGroupBy] = useState<SmartGroupBy>("artist");
	const [selectedSmartGroup, setSelectedSmartGroup] = useState<{ groupBy: SmartGroupBy; key: string; label: string } | null>(null);
	const [showSmartGeneratorModal, setShowSmartGeneratorModal] = useState(false);
	const [generatorGroupBy, setGeneratorGroupBy] = useState<SmartGroupBy>("artist");
	const [generatorIncludeUnknown, setGeneratorIncludeUnknown] = useState(false);
	const [generatorMinTracks, setGeneratorMinTracks] = useState<1 | 2>(1);
	const [generatorDeselectedKeys, setGeneratorDeselectedKeys] = useState<Record<string, boolean>>({});
	const [searchQuery, setSearchQuery] = useState("");
	const [sortState, setSortState] = useState<SortState>(() => loadSortState("symphony_audio_sort_v2", {
		field: "folder",
		direction: "asc"
	}));
	const handleSortChange = (next: SortState) => {
		setSortState(next);
		saveSortState("symphony_audio_sort_v2", next);
	};
	const [actionTrack, setActionTrack] = useState<FileEntry | null>(null);
	const [showNewPlaylistModal, setShowNewPlaylistModal] = useState(false);
	const [newPlaylistName, setNewPlaylistName] = useState("");
	const [playlistPickerTrackIds, setPlaylistPickerTrackIds] = useState<string[] | null>(null);
	const [quickPlaylistName, setQuickPlaylistName] = useState("");
	const [showNewAudiobookPlaylistModal, setShowNewAudiobookPlaylistModal] = useState(false);
	const [newAudiobookPlaylistName, setNewAudiobookPlaylistName] = useState("");
	const [newAudiobookPlaylistPickIds, setNewAudiobookPlaylistPickIds] = useState<Record<string, boolean>>({});
	const [newAudiobookPlaylistSearch, setNewAudiobookPlaylistSearch] = useState("");
	const [addBooksToPlaylistId, setAddBooksToPlaylistId] = useState<string | null>(null);
	const [addBooksPlaylistPickIds, setAddBooksPlaylistPickIds] = useState<Record<string, boolean>>({});
	const [addBooksPlaylistSearch, setAddBooksPlaylistSearch] = useState("");
	const [playerSheetOpen, setPlayerSheetOpen] = useState(false);
	const [fullBleedArt, setFullBleedArt] = useState(() => {
		try {
			return localStorage.getItem("symphony_player_fullbleed") !== "0";
		} catch {
			return true;
		}
	});
	const [showArtControls, setShowArtControls] = useState(true);
	const artControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [playerTouchLocked, setPlayerTouchLocked] = useState(false);
	const [showFullBleedMenu, setShowFullBleedMenu] = useState(false);
	const [palette, setPalette] = useState<ArtworkPalette>(DEFAULT_ARTWORK_PALETTE);
	const [ignoreTrackArt, setIgnoreTrackArt] = useState(() => {
		try {
			return localStorage.getItem("kurodeck_ignore_track_art") === "1";
		} catch {
			return false;
		}
	});
	const [showPlayerSettings, setShowPlayerSettings] = useState(false);
	const [showAudioSettings, setShowAudioSettings] = useState(false);
	const [audioSettingsSubView, setAudioSettingsSubView] = useState<AudioSettingsSubView>("main");
	const [showLinksSheet, setShowLinksSheet] = useState(false);
	const [showNowPlayingQueue, setShowNowPlayingQueue] = useState(false);
	const [showAudiobookBookmarks, setShowAudiobookBookmarks] = useState(false);
	const [showSleepTimerModal, setShowSleepTimerModal] = useState(false);
	const [customSleepMinutes, setCustomSleepMinutes] = useState("20");
	const [showAddAudiobookModal, setShowAddAudiobookModal] = useState(false);
	const [audiobookPickSearch, setAudiobookPickSearch] = useState("");
	const [audiobookPickSelectedIds, setAudiobookPickSelectedIds] = useState<Record<string, boolean>>({});
	const [showAmbienceModal, setShowAmbienceModal] = useState(false);
	const [ambienceSearch, setAmbienceSearch] = useState("");
	const [lyricsModalEntry, setLyricsModalEntry] = useState<FileEntry | null>(null);
	const [lyricsEditing, setLyricsEditing] = useState(false);
	const [lyricsDraft, setLyricsDraft] = useState("");
	const [lyricsSaving, setLyricsSaving] = useState(false);
	const [lyricsStatusMsg, setLyricsStatusMsg] = useState<string | null>(null);
	const lyricsFileInputRef = useRef<HTMLInputElement | null>(null);
	const [showPlayerLiveLyrics, setShowPlayerLiveLyrics] = useState(false);
	const [pcStudioTab, setPcStudioTab] = useState<"lyrics" | "queue">("lyrics");
	const [pcStudioInlineLyricsEdit, setPcStudioInlineLyricsEdit] = useState(false);
	const [pcStudioLyricsDraft, setPcStudioLyricsDraft] = useState("");
	const [pcStudioLyricsSaving, setPcStudioLyricsSaving] = useState(false);
	const [pcStudioLyricsMsg, setPcStudioLyricsMsg] = useState<string | null>(null);
	const pcStudioLyricsFileRef = useRef<HTMLInputElement | null>(null);
	const [playingVideoEntry, setPlayingVideoEntry] = useState<FileEntry | null>(null);
	const [videoProgressVersion, setVideoProgressVersion] = useState(0);
	const videoProgressMap = useMemo(() => {
		void videoProgressVersion;
		return loadVideoProgressMapSync();
	}, [videoProgressVersion]);
	const audiobookUploadInputRef = useRef<HTMLInputElement | null>(null);
	const manualAudiobookUploadInputRef = useRef<HTMLInputElement | null>(null);
	const videoUploadInputRef = useRef<HTMLInputElement | null>(null);
	const phoneFolderScanInputRef = useRef<HTMLInputElement | null>(null);
	const uploadFolderInputRef = useRef<HTMLInputElement | null>(null);
	const uploadTargetFolderRef = useRef<string | undefined>(undefined);
	const pagerViewportRef = useRef<HTMLDivElement | null>(null);
	const pagerTrackRef = useRef<HTMLDivElement | null>(null);
	const pillRef = useRef<HTMLDivElement | null>(null);
	const tabBarRef = useRef<HTMLDivElement | null>(null);
	const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
	const [pillMetrics, setPillMetrics] = useState({
		left: 0,
		width: 0
	});
	const pillMetricsRef = useRef({
		left: 0,
		width: 0
	});
	const pagerDragXRef = useRef(0);
	const pagerRafRef = useRef<number | null>(null);
	const pagerTouchRef = useRef<{
		active: boolean;
		startX: number;
		startY: number;
		startTime: number;
		axis: "none" | "x" | "y";
	}>({
		active: false,
		startX: 0,
		startY: 0,
		startTime: 0,
		axis: "none"
	});
	const subListTouchRef = useRef({
		startX: 0,
		startY: 0,
		active: false
	});
	const sheetOverlayRef = useRef<HTMLDivElement | null>(null);
	const sheetBackdropRef = useRef<HTMLDivElement | null>(null);
	const sheetPanelRef = useRef<HTMLDivElement | null>(null);
	const sheetCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const sheetDragYRef = useRef(0);
	const sheetRafRef = useRef<number | null>(null);
	const sheetTouchRef = useRef<{
		active: boolean;
		startX: number;
		startY: number;
		startTime: number;
		axis: "none" | "x" | "y";
	}>({
		active: false,
		startX: 0,
		startY: 0,
		startTime: 0,
		axis: "none"
	});
	const miniBarRef = useRef<HTMLDivElement | null>(null);
	const miniDragYRef = useRef(0);
	const miniRafRef = useRef<number | null>(null);
	const miniTouchRef = useRef<{
		active: boolean;
		startX: number;
		startY: number;
		startTime: number;
		axis: "none" | "x" | "y";
	}>({
		active: false,
		startX: 0,
		startY: 0,
		startTime: 0,
		axis: "none"
	});
	const formatCountdown = (totalSec: number): string => {
		const safe = Math.max(0, Math.floor(totalSec));
		const hrs = Math.floor(safe / 3600);
		const mins = Math.floor(safe % 3600 / 60);
		const secs = safe % 60;
		const pad = (n: number) => String(n).padStart(2, "0");
		return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
	};
	const toggleIgnoreTrackArt = () => {
		setIgnoreTrackArt((prev) => {
			const next = !prev;
			try {
				localStorage.setItem("kurodeck_ignore_track_art", next ? "1" : "0");
			} catch {}
			return next;
		});
	};
	const openLyricsForEntry = useCallback((entry: FileEntry, startInEdit = false) => {
		const meta = trackMetaMap[entry.id];
		const existingLyrics = ((meta === null || meta === undefined ? undefined : meta.lyrics) || "").trim();
		setLyricsModalEntry(entry);
		setLyricsDraft(existingLyrics);
		setLyricsEditing(startInEdit);
		setLyricsStatusMsg(null);
		if (!existingLyrics) resolveEntryFile(entry).then(async (file) => {
			if (!file) return;
			const parsed = await parseAudioFileTags(file).catch(() => null);
			if (parsed === null || parsed === undefined ? undefined : parsed.lyrics) setLyricsDraft((prev) => prev ? prev : parsed?.lyrics || "");
		});
	}, [trackMetaMap]);
	const clearArtControlsTimer = useCallback(() => {
		if (artControlsTimerRef.current) {
			clearTimeout(artControlsTimerRef.current);
			artControlsTimerRef.current = null;
		}
	}, []);
	useCallback(() => {
		clearArtControlsTimer();
		setShowArtControls(true);
	}, [clearArtControlsTimer]);
	useEffect(() => {
		if (playerSheetOpen) setShowArtControls(true);
		else {
			clearArtControlsTimer();
			setPlayerTouchLocked(false);
			setShowFullBleedMenu(false);
		}
	}, [playerSheetOpen, clearArtControlsTimer]);
	const entryMap = useMemo(() => {
		const m: Record<string, FileEntry> = {};
		for (const e of audioEntries) m[e.id] = e;
		return m;
	}, [audioEntries]);
	const getMeta = (entry: FileEntry): TrackMetadata => {
		return trackMetaMap[entry.id] || {
			id: entry.id,
			title: entry.name.replace(/\.[^.]+$/, ""),
			artist: "<unknown>",
			album: entry.folderPath.split("/").pop() || "Internal Storage",
			genre: "",
			duration: 0,
			hasCustomCover: false,
			playCount: 0,
			lastPlayedAt: 0,
			addedAt: entry.lastModified,
			isFavorite: false,
			resumePositionSec: 0,
			completed: false,
			bookmarks: [],
			isAudiobook: false
		};
	};
	const normalizeAudioFolderPath = useCallback((raw: string) => {
		const cleaned = (raw || "").replace(/^\/+|\/+$/g, "");
		if (!cleaned || cleaned === "Internal Storage") return "";
		if (cleaned.startsWith("Internal Storage/")) return cleaned.slice(17);
		return cleaned;
	}, []);
	const pinnedFolderSet = useMemo(() => new Set((folderPrefs?.pinnedFolders || []).map((p) => normalizeAudioFolderPath(p)).filter(Boolean)), [folderPrefs?.pinnedFolders, normalizeAudioFolderPath]);
	const excludedFolderList = useMemo(() => (folderPrefs?.excludedFolders || []).map((p) => normalizeAudioFolderPath(p)).filter(Boolean), [folderPrefs?.excludedFolders, normalizeAudioFolderPath]);
	const isFolderExcluded = useCallback((normPath: string) => {
		if (!normPath || excludedFolderList.length === 0) return false;
		return excludedFolderList.some((ex) => normPath === ex || normPath.startsWith(`${ex}/`));
	}, [excludedFolderList]);
	const allNonAudiobookEntries = useMemo(() => audioEntries.filter((e) => {
		var _trackMetaMap$e$id;
		return !((_trackMetaMap$e$id = trackMetaMap[e.id]) === null || _trackMetaMap$e$id === undefined ? undefined : _trackMetaMap$e$id.isAudiobook);
	}), [audioEntries, trackMetaMap]);
	const songEntries = useMemo(() => allNonAudiobookEntries.filter((e) => !isFolderExcluded(normalizeAudioFolderPath(e.folderPath))), [allNonAudiobookEntries, isFolderExcluded, normalizeAudioFolderPath]);
	const songEntryMap = useMemo(() => {
		const m: Record<string, FileEntry> = {};
		for (const e of songEntries) m[e.id] = e;
		return m;
	}, [songEntries]);
	const recentlyPlayedTracks = useMemo(() => {
		return songEntries.map((entry) => ({
			entry,
			meta: getMeta(entry)
		})).filter((item) => item.meta.lastPlayedAt > 0).sort((a, b) => b.meta.lastPlayedAt - a.meta.lastPlayedAt);
	}, [songEntries, trackMetaMap]);
	const audiobookEntries = useMemo(() => {
		return sortLibraryItems(audioEntries.filter((e) => Boolean(getMeta(e).isAudiobook)), sortState, {
			getLabel: (e) => getMeta(e).title,
			getDateAdded: (e) => getMeta(e).addedAt || e.lastModified,
			getYear: (e) => resolveAudioYear(e, getMeta(e)).year,
			getSize: (e) => e.size,
			getPlays: (e) => getMeta(e).playCount
		});
	}, [
		audioEntries,
		trackMetaMap,
		sortState
	]);
	const audiobookQueueIds = useMemo(() => audiobookEntries.map((e) => e.id), [audiobookEntries]);
	const isAudiobookPlaylistItem = useCallback((pl: Playlist): boolean => {
		if (pl.isAudiobookPlaylist) return true;
		if (pl.isSmart) return false;
		return pl.trackIds.some((id) => Boolean(trackMetaMap[id]?.isAudiobook));
	}, [trackMetaMap]);
	const audiobookPlaylists = useMemo(() => playlists.filter((pl) => isAudiobookPlaylistItem(pl)), [playlists, isAudiobookPlaylistItem]);
	const eligibleSongsForAutoAudiobookCount = useMemo(() => {
		if (autoAudiobookMinMinutes <= 0) return 0;
		const thresholdSec = autoAudiobookMinMinutes * 60;
		return songEntries.filter((e) => (trackMetaMap[e.id]?.duration || e.durationSec || 0) >= thresholdSec || ["m4b", "aax"].includes(e.extension.toLowerCase())).length;
	}, [songEntries, trackMetaMap, autoAudiobookMinMinutes]);
	const continueListeningAudiobook = useMemo(() => {
		return audiobookEntries.map((entry) => ({
			entry,
			meta: getMeta(entry)
		})).filter(({ meta }) => !meta.completed && ((meta.resumePositionSec || 0) > 0 || meta.lastPlayedAt > 0)).sort((a, b) => (b.meta.lastPlayedAt || 0) - (a.meta.lastPlayedAt || 0))[0] || null;
	}, [audiobookEntries, trackMetaMap]);
	const recentlyPlayedIds = useMemo(() => recentlyPlayedTracks.map((r) => r.entry.id), [recentlyPlayedTracks]);
	useMemo(() => recentlyPlayedTracks.slice(0, 10), [recentlyPlayedTracks]);
	const getTrackGroupInfo = (entry: FileEntry, by: SmartGroupBy | SmartPlaylistRule["groupBy"]) => {
		const meta = getMeta(entry);
		if (by === "recent-added") return (meta.importedAt ?? meta.addedAt ?? entry.lastModified ?? 0) >= Date.now() - 6048e5 ? {
			key: "7d",
			label: "Recently Added",
			isUnknown: false
		} : {
			key: "older",
			label: "Older",
			isUnknown: true
		};
		if (by === "artist") {
			const raw = (meta.artist || "").trim();
			if (!raw || raw === "<unknown>") return {
				key: "__unknown__",
				label: "Unknown Artist",
				isUnknown: true
			};
			return {
				key: raw.toLowerCase(),
				label: raw,
				isUnknown: false
			};
		}
		if (by === "album") {
			const raw = (meta.album || "").trim();
			if (!raw) return {
				key: "__unknown__",
				label: "No Album",
				isUnknown: true
			};
			return {
				key: raw.toLowerCase(),
				label: raw,
				isUnknown: false
			};
		}
		const rawGenre = (meta.genre || "").trim();
		if (!rawGenre) return {
			key: "__unknown__",
			label: "Untagged Genre",
			isUnknown: true
		};
		return {
			key: rawGenre.toLowerCase(),
			label: rawGenre,
			isUnknown: false
		};
	};
	const computeSmartGroups = (by: SmartGroupBy): SmartGroupSummary[] => {
		const map = /* @__PURE__ */ new Map<string, SmartGroupSummary>();
		for (const entry of songEntries) {
			const info = getTrackGroupInfo(entry, by);
			const meta = getMeta(entry);
			const existing = map.get(info.key);
			if (existing) {
				existing.entries.push(entry);
				existing.totalDuration += meta.duration || 0;
				if (!existing.coverUrl && meta.coverUrl) existing.coverUrl = meta.coverUrl;
			} else {
				const saved = playlists.find((p) => {
					var _p$smartRule, _p$smartRule2;
					return p.isSmart && ((_p$smartRule = p.smartRule) === null || _p$smartRule === undefined ? undefined : _p$smartRule.groupBy) === by && ((_p$smartRule2 = p.smartRule) === null || _p$smartRule2 === undefined ? undefined : _p$smartRule2.value.toLowerCase()) === info.key;
				});
				map.set(info.key, {
					key: info.key,
					label: info.label,
					isUnknown: info.isUnknown,
					groupBy: by,
					entries: [entry],
					coverUrl: meta.coverUrl,
					totalDuration: meta.duration || 0,
					savedPlaylist: saved
				});
			}
		}
		return Array.from(map.values()).sort((a, b) => {
			if (a.isUnknown !== b.isUnknown) return a.isUnknown ? 1 : -1;
			if (b.entries.length !== a.entries.length) return b.entries.length - a.entries.length;
			return compareNatural(a.label, b.label);
		});
	};
	const activePagerIndex = Math.max(0, PAGER_TABS.indexOf(subTab));
	const smartGroups = useMemo(() => Math.abs(activePagerIndex - 4) <= 1 ? computeSmartGroups(smartGroupBy) : [], [
		songEntries,
		trackMetaMap,
		playlists,
		smartGroupBy,
		activePagerIndex
	]);
	const generatorAllGroups = useMemo(() => showSmartGeneratorModal ? computeSmartGroups(generatorGroupBy) : [], [
		songEntries,
		trackMetaMap,
		playlists,
		generatorGroupBy,
		showSmartGeneratorModal
	]);
	const generatorCandidateGroups = useMemo(() => generatorAllGroups.filter((g) => g.entries.length >= generatorMinTracks && (generatorIncludeUnknown || !g.isUnknown)), [
		generatorAllGroups,
		generatorMinTracks,
		generatorIncludeUnknown
	]);
	const resolvePlaylistEntries = (pl: Playlist): FileEntry[] => {
		const rule = pl.smartRule;
		if (pl.isSmart && rule) {
			if (rule.groupBy === "recent-added") {
				const cutoff = Date.now() - 6048e5;
				const importTs = (e: FileEntry) => {
					const m = getMeta(e);
					return m.importedAt ?? m.addedAt ?? e.lastModified ?? 0;
				};
				return songEntries.filter((e) => importTs(e) >= cutoff).sort((a, b) => importTs(b) - importTs(a));
			}
			const targetKey = rule.value.toLowerCase();
			return songEntries.filter((e) => getTrackGroupInfo(e, rule.groupBy).key === targetKey);
		}
		return pl.trackIds.map((id) => entryMap[id]).filter((e): e is FileEntry => Boolean(e));
	};
	const folderViewState = useMemo<{
		breadcrumbParts: string[];
		currentTitle: string;
		scopeSongs: FileEntry[];
		totalDurationSec: number;
		subfolders: FolderSubfolderItem[];
		directSongs: FileEntry[];
	}>(() => {
		if (Math.abs(activePagerIndex - 5) > 1) return {
			breadcrumbParts: [],
			currentTitle: "Internal Storage",
			scopeSongs: [],
			totalDurationSec: 0,
			subfolders: [],
			directSongs: []
		};
		const prefix = folderBrowsePath ? `${folderBrowsePath}/` : "";
		const scopeSongs: FileEntry[] = [];
		const subMap = /* @__PURE__ */ new Map<string, FileEntry[]>();
		const directSongsAll: FileEntry[] = [];
		for (const e of allNonAudiobookEntries) {
			const norm = normalizeAudioFolderPath(e.folderPath);
			if (folderBrowsePath === "") {
				scopeSongs.push(e);
				if (!norm) directSongsAll.push(e);
				else {
					const firstSeg = norm.split("/")[0];
					const arr = subMap.get(firstSeg) || [];
					arr.push(e);
					subMap.set(firstSeg, arr);
				}
			} else if (norm === folderBrowsePath) {
				scopeSongs.push(e);
				directSongsAll.push(e);
			} else if (norm.startsWith(prefix)) {
				scopeSongs.push(e);
				const nextSeg = norm.slice(prefix.length).split("/")[0];
				if (nextSeg) {
					const childFull = `${folderBrowsePath}/${nextSeg}`;
					const arr = subMap.get(childFull) || [];
					arr.push(e);
					subMap.set(childFull, arr);
				}
			}
		}
		const q = folderListSearch.trim().toLowerCase();
		const subfolders: FolderSubfolderItem[] = Array.from(subMap.entries()).map(([fullPath, list]) => {
			return {
				fullPath,
				name: fullPath.split("/").pop() || fullPath,
				songs: list,
				durationSec: list.reduce((acc, item) => acc + (getMeta(item).duration || 0), 0),
				isPinned: pinnedFolderSet.has(fullPath),
				isExcluded: isFolderExcluded(fullPath)
			};
		}).filter((sf) => !q || sf.name.toLowerCase().includes(q) || sf.fullPath.toLowerCase().includes(q)).sort((a, b) => {
			if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
			return compareNatural(a.name, b.name);
		});
		const sortedDirectSongs = sortLibraryItems(q ? directSongsAll.filter((e) => {
			const m = getMeta(e);
			return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q) || m.album.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
		}) : directSongsAll, sortState, {
			getLabel: (e) => getMeta(e).title,
			getDateAdded: (e) => getMeta(e).addedAt || e.lastModified,
			getYear: (e) => resolveAudioYear(e, getMeta(e)).year,
			getSize: (e) => e.size,
			getPlays: (e) => getMeta(e).playCount,
			getFolderPath: (e) => e.folderPath,
			getFileName: (e) => e.name
		});
		const totalDurationSec = scopeSongs.reduce((acc, item) => acc + (getMeta(item).duration || 0), 0);
		const breadcrumbParts = folderBrowsePath ? folderBrowsePath.split("/").filter(Boolean) : [];
		return {
			breadcrumbParts,
			currentTitle: breadcrumbParts.length > 0 ? breadcrumbParts[breadcrumbParts.length - 1] : "Internal Storage",
			scopeSongs,
			totalDurationSec,
			subfolders,
			directSongs: sortedDirectSongs
		};
	}, [
		allNonAudiobookEntries,
		trackMetaMap,
		activePagerIndex,
		folderBrowsePath,
		folderListSearch,
		sortState,
		normalizeAudioFolderPath,
		pinnedFolderSet,
		isFolderExcluded
	]);
	const artistsList = useMemo(() => {
		if (Math.abs(activePagerIndex - 6) > 1) return [];
		const map = /* @__PURE__ */ new Map<string, FileEntry[]>();
		for (const e of songEntries) {
			const artist = getMeta(e).artist || "<unknown>";
			const arr = map.get(artist) || [];
			arr.push(e);
			map.set(artist, arr);
		}
		return Array.from(map.entries()).sort((a, b) => compareNatural(a[0], b[0]));
	}, [
		songEntries,
		trackMetaMap,
		activePagerIndex
	]);
	const albumsList = useMemo(() => {
		if (Math.abs(activePagerIndex - 7) > 1) return [];
		const map = /* @__PURE__ */ new Map<string, FileEntry[]>();
		for (const e of songEntries) {
			const album = getMeta(e).album || e.folderPath.split("/").pop() || "Single";
			const arr = map.get(album) || [];
			arr.push(e);
			map.set(album, arr);
		}
		return Array.from(map.entries()).sort((a, b) => compareNatural(a[0], b[0]));
	}, [
		songEntries,
		trackMetaMap,
		activePagerIndex
	]);
	const sortedVideoEntries = useMemo(() => {
		return sortLibraryItems(videoEntries, sortState.field === "plays" ? {
			field: "folder",
			direction: "asc"
		} : sortState, {
			getLabel: (e) => e.name.replace(/\.[^.]+$/, ""),
			getDateAdded: (e) => e.lastModified,
			getYear: (e) => resolveAudioYear(e).year,
			getSize: (e) => e.size,
			getFolderPath: (e) => e.folderPath,
			getFileName: (e) => e.name
		});
	}, [videoEntries, sortState]);
	const visibleSongs = useMemo(() => {
		var _playlists$find;
		let list = [...songEntries];
		if (subTab === "library" && activeFilter) {
			if (activeFilter === "favorites") list = list.filter((e) => getMeta(e).isFavorite);
			else if (activeFilter === "recent-added") {
				const cutoff = Date.now() - 6048e5;
				const importTs = (e: FileEntry) => {
					const m = getMeta(e);
					return m.importedAt ?? m.addedAt ?? e.lastModified ?? 0;
				};
				list = list.filter((e) => importTs(e) >= cutoff).sort((a, b) => importTs(b) - importTs(a));
			} else if (activeFilter === "recent-played") list = list.filter((e) => getMeta(e).lastPlayedAt > 0).sort((a, b) => getMeta(b).lastPlayedAt - getMeta(a).lastPlayedAt);
			else if (activeFilter === "most-played") list = list.filter((e) => getMeta(e).playCount > 0).sort((a, b) => getMeta(b).playCount - getMeta(a).playCount);
			else if (activeFilter === "not-played") list = list.filter((e) => getMeta(e).playCount === 0);
		} else if (subTab === "library" && selectedSmartGroup) list = list.filter((e) => getTrackGroupInfo(e, selectedSmartGroup.groupBy).key === selectedSmartGroup.key);
		else if ((subTab === "library" || subTab === "audiobooks") && selectedPlaylistId) {
			const pl = playlists.find((p) => p.id === selectedPlaylistId);
			if (pl) list = resolvePlaylistEntries(pl);
			else list = [];
		} else if (subTab === "folders" && selectedFolder !== null) list = list.filter((e) => (e.folderPath || "Internal Storage") === selectedFolder);
		else if (subTab === "artists" && selectedArtist !== null) list = list.filter((e) => (getMeta(e).artist || "<unknown>") === selectedArtist);
		else if (subTab === "albums" && selectedAlbum !== null) list = list.filter((e) => (getMeta(e).album || e.folderPath.split("/").pop() || "Single") === selectedAlbum);
		if (searchQuery.trim()) {
			const q = searchQuery.toLowerCase();
			list = list.filter((e) => {
				const m = getMeta(e);
				return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q) || m.album.toLowerCase().includes(q) || (m.genre || "").toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
			});
		}
		const isViewingRecentAddedPlaylist = (subTab === "library" || subTab === "audiobooks") && Boolean(selectedPlaylistId) && ((_playlists$find = playlists.find((p) => p.id === selectedPlaylistId)) === null || _playlists$find === undefined || (_playlists$find = _playlists$find.smartRule) === null || _playlists$find === undefined ? undefined : _playlists$find.groupBy) === "recent-added";
		if (activeFilter !== "recent-added" && activeFilter !== "recent-played" && activeFilter !== "most-played" && !isViewingRecentAddedPlaylist) list = sortLibraryItems(list, sortState, {
			getLabel: (e) => getMeta(e).title,
			getDateAdded: (e) => getMeta(e).addedAt || e.lastModified,
			getYear: (e) => resolveAudioYear(e, getMeta(e)).year,
			getSize: (e) => e.size,
			getPlays: (e) => getMeta(e).playCount,
			getFolderPath: (e) => e.folderPath,
			getFileName: (e) => e.name
		});
		return list;
	}, [
		songEntries,
		subTab,
		activeFilter,
		selectedSmartGroup,
		selectedPlaylistId,
		selectedFolder,
		selectedArtist,
		selectedAlbum,
		searchQuery,
		sortState,
		playlists,
		entryMap,
		songEntryMap,
		trackMetaMap
	]);
	const visibleSongIds = useMemo(() => visibleSongs.map((s) => s.id), [visibleSongs]);
	const currentEntry = currentTrackId ? entryMap[currentTrackId] || null : null;
	const currentMeta = currentEntry ? getMeta(currentEntry) : null;
	const currentEffectiveDuration = duration > 0 ? duration : (currentMeta === null || currentMeta === undefined ? undefined : currentMeta.duration) || 0;
	const isCurrentAudiobook = Boolean(currentEntry && getMeta(currentEntry).isAudiobook);
	const lyricsModalMeta = useMemo(() => lyricsModalEntry ? trackMetaMap[lyricsModalEntry.id] || null : null, [lyricsModalEntry, trackMetaMap]);
	const activeModalLyricsSource = lyricsEditing ? lyricsDraft : lyricsDraft || (lyricsModalMeta === null || lyricsModalMeta === undefined ? undefined : lyricsModalMeta.lyrics) || "";
	const parsedModalLyrics = useMemo(() => parseLyricsText(activeModalLyricsSource), [activeModalLyricsSource]);
	useEffect(() => {
		let cancelled = false;
		setPcStudioInlineLyricsEdit(false);
		setPcStudioLyricsMsg(null);
		const existing = ((currentMeta === null || currentMeta === undefined ? undefined : currentMeta.lyrics) || "").trim();
		setPcStudioLyricsDraft(existing);
		if (!existing && currentEntry) {
			const targetId = currentEntry.id;
			const targetBase = currentEntry.name.replace(/\.[^.]+$/, "").trim().toLowerCase();
			const sameFolderSidecars = lyricEntries.filter((e) => e.folderPath === currentEntry.folderPath);
			const matchedSidecar = sameFolderSidecars.find((e) => e.extension.toLowerCase() === "lrc" && e.name.replace(/\.[^.]+$/, "").trim().toLowerCase() === targetBase) || sameFolderSidecars.find((e) => e.extension.toLowerCase() === "txt" && e.name.replace(/\.[^.]+$/, "").trim().toLowerCase() === targetBase);
			(async () => {
				if (matchedSidecar) {
					const sf = await resolveEntryFile(matchedSidecar).catch(() => null);
					if (sf && !cancelled) {
						const txt = (await sf.text().catch(() => "")).replace(/^\uFEFF/, "").trim();
						if (txt && !cancelled && currentTrackId === targetId) {
							setPcStudioLyricsDraft((prev) => prev || txt);
							return;
						}
					}
				}
				const file = await resolveEntryFile(currentEntry).catch(() => null);
				if (!file || cancelled) return;
				const parsed = await parseAudioFileTags(file).catch(() => null);
				if (parsed?.lyrics && !cancelled && currentTrackId === targetId) {
					setPcStudioLyricsDraft((prev) => prev || parsed.lyrics || "");
				}
			})();
		}
		return () => {
			cancelled = true;
		};
	}, [currentTrackId, currentEntry, currentMeta?.lyrics, lyricEntries]);
	const activePcLyricsSource = pcStudioInlineLyricsEdit ? pcStudioLyricsDraft : (currentMeta === null || currentMeta === undefined ? undefined : currentMeta.lyrics) || pcStudioLyricsDraft || "";
	const parsedPcStudioLyrics = useMemo(() => parseLyricsText(activePcLyricsSource), [activePcLyricsSource]);
	const activeCurrentLyricIndex = useMemo(() => {
		if (!currentEntry || !parsedPcStudioLyrics.hasTimestamps) return -1;
		return findActiveLyricIndex(parsedPcStudioLyrics.lines, currentTime);
	}, [currentEntry, parsedPcStudioLyrics, currentTime]);
	const currentLiveLyricLine = activeCurrentLyricIndex >= 0 ? parsedPcStudioLyrics.lines[activeCurrentLyricIndex]?.text || "" : "";
	const nextLiveLyricLine = activeCurrentLyricIndex >= 0 && activeCurrentLyricIndex + 1 < parsedPcStudioLyrics.lines.length ? parsedPcStudioLyrics.lines[activeCurrentLyricIndex + 1]?.text || "" : "";
	const hasCurrentTrackLyrics = Boolean(activePcLyricsSource.trim());
	const cycleAudiobookSpeed = () => {
		onChangeAudiobookSpeed(AUDIOBOOK_SPEEDS[(AUDIOBOOK_SPEEDS.findIndex((s) => Math.abs(s - audiobookSpeed) < .01) + 1) % AUDIOBOOK_SPEEDS.length]);
	};
	const isInsideSubList = (subTab === "library" && (activeFilter !== null || selectedPlaylistId !== null || selectedSmartGroup !== null)) || (subTab === "audiobooks" && selectedPlaylistId !== null) || (subTab === "folders" && selectedFolder !== null) || (subTab === "artists" && selectedArtist !== null) || (subTab === "albums" && selectedAlbum !== null);
	const currentSubListTitle = useMemo(() => {
		if (subTab === "library" || subTab === "audiobooks") {
			if (activeFilter === "all") return "All songs";
			if (activeFilter === "favorites") return "Favorites";
			if (activeFilter === "recent-added") return "Recently added";
			if (activeFilter === "recent-played") return "Recently played";
			if (activeFilter === "most-played") return "Most played";
			if (activeFilter === "not-played") return "Not played";
			if (selectedSmartGroup) return `${selectedSmartGroup.groupBy === "artist" ? "Artist" : selectedSmartGroup.groupBy === "album" ? "Album" : "Genre"}: ${selectedSmartGroup.label}`;
			if (selectedPlaylistId) {
				var _playlists$find2;
				return ((_playlists$find2 = playlists.find((p) => p.id === selectedPlaylistId)) === null || _playlists$find2 === undefined ? undefined : _playlists$find2.name) || "Playlist";
			}
		}
		if (subTab === "folders" && selectedFolder !== null) return selectedFolder.split("/").pop() || "Internal Storage";
		if (subTab === "artists" && selectedArtist !== null) return selectedArtist;
		if (subTab === "albums" && selectedAlbum !== null) return selectedAlbum;
		return "";
	}, [
		subTab,
		activeFilter,
		selectedSmartGroup,
		selectedPlaylistId,
		selectedFolder,
		selectedArtist,
		selectedAlbum,
		playlists
	]);
	const sortedVideoIds = useMemo(() => sortedVideoEntries.map((v) => v.id), [sortedVideoEntries]);
	const folderScopeSongIds = useMemo(() => folderViewState.directSongs.length > 0 ? folderViewState.directSongs.map((s) => s.id) : folderViewState.scopeSongs.map((s) => s.id), [folderViewState.directSongs, folderViewState.scopeSongs]);
	const isVideoScope = subTab === "videos" && !isInsideSubList;
	const activePickScopeIds = useMemo(() => {
		if (isVideoScope) return sortedVideoIds;
		if (subTab === "audiobooks" && !isInsideSubList) return audiobookQueueIds;
		if (subTab === "recent" && !isInsideSubList) return recentlyPlayedIds;
		if (subTab === "folders" && !isInsideSubList) return folderScopeSongIds;
		return visibleSongIds;
	}, [
		isVideoScope,
		sortedVideoIds,
		subTab,
		isInsideSubList,
		audiobookQueueIds,
		recentlyPlayedIds,
		folderScopeSongIds,
		visibleSongIds
	]);
	const smartPick = useSmartPick({
		orderedIds: activePickScopeIds,
		scopeKey: `${subTab}:${isInsideSubList ? currentSubListTitle : "root"}`
	});
	const prevVideoScopeRef = useRef(isVideoScope);
	useEffect(() => {
		if (prevVideoScopeRef.current !== isVideoScope) {
			prevVideoScopeRef.current = isVideoScope;
			smartPick.setPickedIds([]);
		}
	}, [isVideoScope, smartPick.setPickedIds]);
	const videoEntryMap = useMemo(() => {
		const m: Record<string, FileEntry> = {};
		for (const v of videoEntries) m[v.id] = v;
		return m;
	}, [videoEntries]);
	const pickedAudioEntries = useMemo(() => smartPick.pickedIds.map((id) => entryMap[id]).filter((e): e is FileEntry => Boolean(e)), [smartPick.pickedIds, entryMap]);
	const pickedVideoEntries = useMemo(() => smartPick.pickedIds.map((id) => videoEntryMap[id]).filter((e): e is FileEntry => Boolean(e)), [smartPick.pickedIds, videoEntryMap]);
	const activePickedCount = isVideoScope ? pickedVideoEntries.length : pickedAudioEntries.length;
	const allVisiblePicked = activePickScopeIds.length > 0 && activePickScopeIds.every((id) => smartPick.pickedSet.has(id));
	const handleDeletePickedBatch = async () => {
		const targets = isVideoScope ? pickedVideoEntries : pickedAudioEntries;
		if (targets.length === 0) return;
		smartPick.exitPickMode();
		if (onDeleteFiles) await onDeleteFiles(targets);
		else for (const target of targets) await onDeleteFile(target);
	};
	const handleBackFromSubList = () => {
		setActiveFilter(null);
		setSelectedSmartGroup(null);
		setSelectedPlaylistId(null);
		setSelectedFolder(null);
		setFolderBrowsePath("");
		setFolderListSearch("");
		setFolderMenuOpen(false);
		setSelectedArtist(null);
		setSelectedAlbum(null);
		setSearchQuery("");
	};
	const formatSmartPlaylistName = (by: SmartGroupBy, label: string) => {
		return `${by === "artist" ? "Artist" : by === "album" ? "Album" : "Genre"}: ${label}`;
	};
	const openSmartGenerator = (initialBy: SmartGroupBy = smartGroupBy) => {
		setGeneratorGroupBy(initialBy);
		setGeneratorDeselectedKeys({});
		setShowSmartGeneratorModal(true);
	};
	const selectedSmartGroupSaved = useMemo(() => {
		if (!selectedSmartGroup) return false;
		return playlists.some((p) => {
			var _p$smartRule3, _p$smartRule4;
			return p.isSmart && ((_p$smartRule3 = p.smartRule) === null || _p$smartRule3 === undefined ? undefined : _p$smartRule3.groupBy) === selectedSmartGroup.groupBy && ((_p$smartRule4 = p.smartRule) === null || _p$smartRule4 === undefined ? undefined : _p$smartRule4.value.toLowerCase()) === selectedSmartGroup.key;
		});
	}, [selectedSmartGroup, playlists]);
	useEffect(() => {
		let cancelled = false;
		if (!currentMeta?.coverUrl || ignoreTrackArt) {
			setPalette(DEFAULT_ARTWORK_PALETTE);
			return;
		}
		extractArtworkPalette(currentMeta.coverUrl).then((extracted) => {
			if (!cancelled) setPalette(extracted);
		});
		return () => {
			cancelled = true;
		};
	}, [currentMeta === null || currentMeta === undefined ? undefined : currentMeta.coverUrl, ignoreTrackArt]);
	const theme = wallpaperActive && wallpaperPalette ? wallpaperPalette : DEFAULT_PLAYER_THEME;
	const effectivePalette = wallpaperActive && wallpaperPalette ? wallpaperPalette : palette;
	const accentGradient = `linear-gradient(90deg, ${theme.accentGradientFrom}, ${theme.accentGradientTo})`;
	useEffect(() => {
		if (!currentEntry) {
			setPlayerSheetOpen(false);
			setShowAudiobookBookmarks(false);
			sheetDragYRef.current = 0;
		}
	}, [currentEntry]);
	useEffect(() => {
		setShowAudiobookBookmarks(false);
	}, [currentTrackId]);
	useEffect(() => {
		return () => {
			if (pagerRafRef.current !== null) cancelAnimationFrame(pagerRafRef.current);
			if (miniRafRef.current !== null) cancelAnimationFrame(miniRafRef.current);
			if (sheetRafRef.current !== null) cancelAnimationFrame(sheetRafRef.current);
			if (sheetCloseTimerRef.current !== null) clearTimeout(sheetCloseTimerRef.current);
		};
	}, []);
	const measureActivePill = () => {
		const activeBtn = tabButtonRefs.current[subTab];
		if (!activeBtn) {
			const zero = {
				left: 0,
				width: 0
			};
			pillMetricsRef.current = zero;
			setPillMetrics(zero);
			return;
		}
		const next = {
			left: activeBtn.offsetLeft,
			width: activeBtn.offsetWidth
		};
		pillMetricsRef.current = next;
		setPillMetrics(next);
	};
	useLayoutEffect(() => {
		measureActivePill();
		const activeBtn = tabButtonRefs.current[subTab];
		if (activeBtn) activeBtn.scrollIntoView({
			behavior: "smooth",
			inline: "center",
			block: "nearest"
		});
	}, [
		subTab,
		audiobookEntries.length,
		recentlyPlayedTracks.length,
		videoEntries.length,
		queueIds.length
	]);
	useEffect(() => {
		const onResize = () => measureActivePill();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [subTab]);
	const applyPagerTransformDirect = (dragPx: number, animate: boolean) => {
		const track = pagerTrackRef.current;
		if (track) {
			track.style.transition = animate ? "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
			track.style.transform = dragPx === 0 ? `translate3d(-${activePagerIndex * 100}%, 0, 0)` : `translate3d(calc(-${activePagerIndex * 100}% + ${dragPx}px), 0, 0)`;
		}
		const pill = pillRef.current;
		if (pill) {
			pill.style.transition = animate ? "left 240ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
			if (dragPx === 0 || !pagerViewportRef.current) {
				pill.style.left = `${pillMetricsRef.current.left}px`;
				pill.style.width = `${pillMetricsRef.current.width}px`;
			} else {
				const widthPx = pagerViewportRef.current.clientWidth || 1;
				const progress = -dragPx / widthPx;
				const targetIdx = progress > 0 ? activePagerIndex + 1 : activePagerIndex - 1;
				const currentBtn = tabButtonRefs.current[PAGER_TABS[activePagerIndex]];
				const targetBtn = targetIdx >= 0 && targetIdx < PAGER_TABS.length ? tabButtonRefs.current[PAGER_TABS[targetIdx]] : null;
				if (currentBtn && targetBtn) {
					const t = Math.min(1, Math.abs(progress));
					const left = currentBtn.offsetLeft + (targetBtn.offsetLeft - currentBtn.offsetLeft) * t;
					const width = currentBtn.offsetWidth + (targetBtn.offsetWidth - currentBtn.offsetWidth) * t;
					pill.style.left = `${left}px`;
					pill.style.width = `${width}px`;
				}
			}
		}
	};
	const isInteractiveTarget = (target: EventTarget | null) => {
		if (!(target instanceof HTMLElement)) return false;
		return Boolean(target.closest("[data-horizontal-shelf=\"true\"], [data-pick-rail=\"true\"], .steady-drag, input, textarea, select"));
	};
	const handlePagerTouchStart = (e: ReactTouchEvent) => {
		if (smartPick.isDraggingPickRef.current) return;
		if (isInsideSubList || subTab === "search" || playerSheetOpen) return;
		if (e.touches.length !== 1 || isInteractiveTarget(e.target)) return;
		const touch = e.touches[0];
		if (pagerRafRef.current !== null) {
			cancelAnimationFrame(pagerRafRef.current);
			pagerRafRef.current = null;
		}
		pagerDragXRef.current = 0;
		pagerTouchRef.current = {
			active: true,
			startX: touch.clientX,
			startY: touch.clientY,
			startTime: performance.now(),
			axis: "none"
		};
	};
	const handlePagerTouchMove = (e: ReactTouchEvent) => {
		const state = pagerTouchRef.current;
		if (smartPick.isDraggingPickRef.current) {
			state.active = false;
			return;
		}
		if (!state.active || e.touches.length !== 1) return;
		const touch = e.touches[0];
		const dx = touch.clientX - state.startX;
		const dy = touch.clientY - state.startY;
		if (state.axis === "none") {
			if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
			if (Math.abs(dx) > Math.abs(dy) * 1.05) state.axis = "x";
			else {
				state.axis = "y";
				state.active = false;
				return;
			}
		}
		if (state.axis === "x") {
			const atStart = activePagerIndex === 0 && dx > 0;
			const atEnd = activePagerIndex === PAGER_TABS.length - 1 && dx < 0;
			const clampedDx = atStart || atEnd ? dx * .28 : dx;
			pagerDragXRef.current = clampedDx;
			if (pagerRafRef.current === null) pagerRafRef.current = requestAnimationFrame(() => {
				pagerRafRef.current = null;
				applyPagerTransformDirect(pagerDragXRef.current, false);
			});
		}
	};
	const handlePagerTouchEnd = () => {
		var _pagerViewportRef$cur;
		const state = pagerTouchRef.current;
		if (pagerRafRef.current !== null) {
			cancelAnimationFrame(pagerRafRef.current);
			pagerRafRef.current = null;
		}
		const finalDragX = pagerDragXRef.current;
		pagerDragXRef.current = 0;
		if (!state.active) {
			applyPagerTransformDirect(0, true);
			return;
		}
		state.active = false;
		const velocity = finalDragX / Math.max(1, performance.now() - state.startTime);
		const viewportWidth = ((_pagerViewportRef$cur = pagerViewportRef.current) === null || _pagerViewportRef$cur === undefined ? undefined : _pagerViewportRef$cur.clientWidth) || 360;
		const passedDistance = Math.abs(finalDragX) > viewportWidth * .13;
		const passedVelocity = Math.abs(velocity) > .24;
		if (state.axis === "x" && (passedDistance || passedVelocity)) {
			if (finalDragX > 0 && activePagerIndex > 0) {
				if (pagerTrackRef.current) pagerTrackRef.current.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
				if (pillRef.current) pillRef.current.style.transition = "left 240ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms cubic-bezier(0.22, 1, 0.36, 1)";
				setSubTab(PAGER_TABS[activePagerIndex - 1]);
				return;
			}
			if (finalDragX < 0 && activePagerIndex < PAGER_TABS.length - 1) {
				if (pagerTrackRef.current) pagerTrackRef.current.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
				if (pillRef.current) pillRef.current.style.transition = "left 240ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms cubic-bezier(0.22, 1, 0.36, 1)";
				setSubTab(PAGER_TABS[activePagerIndex + 1]);
				return;
			}
		}
		applyPagerTransformDirect(0, true);
	};
	const handleSubListTouchStart = (e: ReactTouchEvent) => {
		if (smartPick.isDraggingPickRef.current) return;
		if (e.touches.length !== 1 || isInteractiveTarget(e.target)) return;
		const t = e.touches[0];
		subListTouchRef.current = {
			startX: t.clientX,
			startY: t.clientY,
			active: true
		};
	};
	const handleSubListTouchEnd = (e: ReactTouchEvent) => {
		const s = subListTouchRef.current;
		if (smartPick.isDraggingPickRef.current) {
			s.active = false;
			return;
		}
		if (!s.active || e.changedTouches.length === 0) return;
		s.active = false;
		const t = e.changedTouches[0];
		const dx = t.clientX - s.startX;
		const dy = t.clientY - s.startY;
		if (dx > 48 && dx > Math.abs(dy) * 1.15) handleBackFromSubList();
	};
	useLayoutEffect(() => {
		const overlay = sheetOverlayRef.current;
		const panel = sheetPanelRef.current;
		const backdrop = sheetBackdropRef.current;
		const mini = miniBarRef.current;
		if (!overlay || !panel || !backdrop) return;
		if (sheetCloseTimerRef.current !== null) {
			clearTimeout(sheetCloseTimerRef.current);
			sheetCloseTimerRef.current = null;
		}
		if (playerSheetOpen) {
			overlay.style.visibility = "visible";
			overlay.style.pointerEvents = "auto";
			requestAnimationFrame(() => {
				if (!sheetPanelRef.current || !sheetBackdropRef.current) return;
				if (isPcLayout) {
					sheetPanelRef.current.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease, background-color 450ms ease";
					sheetPanelRef.current.style.transform = "translate3d(0, 0px, 0) scale(1)";
					sheetPanelRef.current.style.opacity = "1";
				} else {
					sheetPanelRef.current.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 450ms ease";
					sheetPanelRef.current.style.transform = "translate3d(0, 0px, 0) scale(1)";
					sheetPanelRef.current.style.opacity = "1";
				}
				sheetBackdropRef.current.style.transition = "opacity 240ms ease";
				sheetBackdropRef.current.style.opacity = "0.78";
			});
			if (mini) {
				mini.style.transition = "opacity 180ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
				mini.style.opacity = "0";
			}
		} else {
			if (isPcLayout) {
				panel.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, background-color 450ms ease";
				panel.style.transform = "translate3d(0, 14px, 0) scale(0.97)";
				panel.style.opacity = "0";
			} else {
				panel.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), background-color 450ms ease";
				panel.style.transform = "translate3d(0, 100%, 0) scale(1)";
				panel.style.opacity = "1";
			}
			backdrop.style.transition = "opacity 220ms ease";
			backdrop.style.opacity = "0";
			overlay.style.pointerEvents = "none";
			if (mini) {
				mini.style.transition = "opacity 200ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
				mini.style.opacity = "1";
				mini.style.transform = "translate3d(0, 0px, 0)";
			}
			sheetCloseTimerRef.current = setTimeout(() => {
				if (sheetOverlayRef.current && !playerSheetOpen) sheetOverlayRef.current.style.visibility = "hidden";
			}, 240);
		}
	}, [playerSheetOpen, isPcLayout]);
	const applyMiniRevealDirect = (dragUpY: number, animate: boolean) => {
		const viewportH = typeof window !== "undefined" ? window.innerHeight || 780 : 780;
		const dockOffset = Math.max(240, viewportH - 72);
		const panel = sheetPanelRef.current;
		const backdrop = sheetBackdropRef.current;
		const overlay = sheetOverlayRef.current;
		const mini = miniBarRef.current;
		if (overlay && dragUpY < 0) overlay.style.visibility = "visible";
		const currentY = Math.max(0, dockOffset + dragUpY);
		const progress = Math.min(1, Math.max(0, 1 - currentY / dockOffset));
		if (panel) {
			panel.style.transition = animate ? "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 450ms ease" : "none";
			panel.style.transform = dragUpY === 0 && !animate ? `translate3d(0, ${dockOffset}px, 0) scale(0.96)` : `translate3d(0, ${currentY}px, 0) scale(${.96 + progress * .04})`;
		}
		if (backdrop) {
			backdrop.style.transition = animate ? "opacity 220ms ease" : "none";
			backdrop.style.opacity = String(.76 * progress);
		}
		if (mini) {
			mini.style.transition = animate ? "opacity 200ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
			mini.style.opacity = String(Math.max(0, 1 - progress * 2.2));
			mini.style.transform = `translate3d(0, ${Math.max(-44, dragUpY * .28)}px, 0)`;
		}
	};
	const beginMiniDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
		if (isPcLayout) return;
		const el = target instanceof Element ? target : null;
		if (el?.closest("[data-mini-no-drag=\"true\"]")) return;
		if (miniRafRef.current !== null) {
			cancelAnimationFrame(miniRafRef.current);
			miniRafRef.current = null;
		}
		if (sheetCloseTimerRef.current !== null) {
			clearTimeout(sheetCloseTimerRef.current);
			sheetCloseTimerRef.current = null;
		}
		miniDragYRef.current = 0;
		miniTouchRef.current = {
			active: true,
			startX: clientX,
			startY: clientY,
			startTime: performance.now(),
			axis: "none"
		};
	};
	const moveMiniDrag = (clientX: number, clientY: number) => {
		const s = miniTouchRef.current;
		if (!s.active) return;
		const dx = clientX - s.startX;
		const dy = clientY - s.startY;
		if (s.axis === "none") {
			if (Math.abs(dy) < 4 && Math.abs(dx) < 4) return;
			if (dy < -4 && Math.abs(dy) > Math.abs(dx) * .9) s.axis = "y";
			else {
				s.axis = "x";
				s.active = false;
				return;
			}
		}
		if (s.axis === "y") {
			const maxPull = typeof window !== "undefined" ? -(window.innerHeight || 780) : -780;
			miniDragYRef.current = Math.max(maxPull, Math.min(0, dy));
			if (miniRafRef.current === null) miniRafRef.current = requestAnimationFrame(() => {
				miniRafRef.current = null;
				applyMiniRevealDirect(miniDragYRef.current, false);
			});
		}
	};
	const endMiniDrag = () => {
		const s = miniTouchRef.current;
		if (miniRafRef.current !== null) {
			cancelAnimationFrame(miniRafRef.current);
			miniRafRef.current = null;
		}
		const finalY = miniDragYRef.current;
		miniDragYRef.current = 0;
		const velocityY = finalY / Math.max(1, performance.now() - s.startTime);
		const viewportH = typeof window !== "undefined" ? window.innerHeight || 780 : 780;
		if (s.active && s.axis === "y" && (finalY < -Math.min(110, viewportH * .14) || velocityY < -.24)) {
			s.active = false;
			setShowArtControls(true);
			setPlayerSheetOpen(true);
			return;
		}
		const wasDraggingY = s.active && s.axis === "y";
		s.active = false;
		if (wasDraggingY) {
			if (sheetPanelRef.current && sheetBackdropRef.current && sheetOverlayRef.current) {
				sheetPanelRef.current.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 450ms ease";
				sheetPanelRef.current.style.transform = "translate3d(0, 100%, 0) scale(1)";
				sheetBackdropRef.current.style.transition = "opacity 200ms ease";
				sheetBackdropRef.current.style.opacity = "0";
				sheetCloseTimerRef.current = setTimeout(() => {
					if (sheetOverlayRef.current && !playerSheetOpen) sheetOverlayRef.current.style.visibility = "hidden";
				}, 220);
			}
			if (miniBarRef.current) {
				miniBarRef.current.style.transition = "opacity 180ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
				miniBarRef.current.style.opacity = "1";
				miniBarRef.current.style.transform = "translate3d(0, 0px, 0)";
			}
		}
	};
	const handleMiniTouchStart = (e: ReactTouchEvent) => {
		if (e.touches.length !== 1) return;
		beginMiniDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
	};
	const handleMiniTouchMove = (e: ReactTouchEvent) => {
		if (e.touches.length !== 1) return;
		moveMiniDrag(e.touches[0].clientX, e.touches[0].clientY);
	};
	const handleMiniTouchEnd = () => {
		endMiniDrag();
	};
	const handleMiniPointerDown = (e: ReactPointerEvent) => {
		if (e.pointerType === "touch") return;
		beginMiniDrag(e.clientX, e.clientY, e.target);
	};
	const handleMiniPointerMove = (e: ReactPointerEvent) => {
		if (e.pointerType === "touch") return;
		moveMiniDrag(e.clientX, e.clientY);
	};
	const handleMiniPointerUp = (e: ReactPointerEvent) => {
		if (e.pointerType === "touch") return;
		endMiniDrag();
	};
	const applySheetTransformDirect = (dragY: number, animate: boolean) => {
		const viewportH = typeof window !== "undefined" ? window.innerHeight || 780 : 780;
		const clampedDrag = Math.max(0, dragY);
		const panel = sheetPanelRef.current;
		if (panel) {
			const scale = Math.max(.94, 1 - clampedDrag / 4200);
			panel.style.transition = animate ? "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), background-color 450ms ease" : "none";
			panel.style.transform = `translate3d(0, ${clampedDrag}px, 0) scale(${scale})`;
		}
		const backdrop = sheetBackdropRef.current;
		if (backdrop) {
			backdrop.style.transition = animate ? "opacity 220ms ease" : "none";
			backdrop.style.opacity = String(Math.max(0, .76 * (1 - clampedDrag / (viewportH * .75))));
		}
		const mini = miniBarRef.current;
		if (mini) {
			mini.style.transition = animate ? "opacity 200ms ease" : "none";
			mini.style.opacity = String(Math.min(1, clampedDrag / 280));
		}
	};
	const beginSheetDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
		if (!playerSheetOpen || isPcLayout || playerTouchLocked) return;
		const el = target instanceof Element ? target : null;
		if (el?.closest("[data-sheet-no-drag=\"true\"], button, input, .steady-drag")) return;
		if (sheetRafRef.current !== null) {
			cancelAnimationFrame(sheetRafRef.current);
			sheetRafRef.current = null;
		}
		sheetDragYRef.current = 0;
		sheetTouchRef.current = {
			active: true,
			startX: clientX,
			startY: clientY,
			startTime: performance.now(),
			axis: "none"
		};
	};
	const moveSheetDrag = (clientX: number, clientY: number) => {
		const s = sheetTouchRef.current;
		if (!s.active) return;
		const dx = clientX - s.startX;
		const dy = clientY - s.startY;
		if (s.axis === "none") {
			if (Math.abs(dy) < 5 && Math.abs(dx) < 5) return;
			if (dy > 5 && dy > Math.abs(dx) * .95) s.axis = "y";
			else {
				s.axis = "x";
				s.active = false;
				return;
			}
		}
		if (s.axis === "y") {
			sheetDragYRef.current = Math.max(0, dy);
			if (sheetRafRef.current === null) sheetRafRef.current = requestAnimationFrame(() => {
				sheetRafRef.current = null;
				applySheetTransformDirect(sheetDragYRef.current, false);
			});
		}
	};
	const endSheetDrag = () => {
		const s = sheetTouchRef.current;
		if (sheetRafRef.current !== null) {
			cancelAnimationFrame(sheetRafRef.current);
			sheetRafRef.current = null;
		}
		const finalY = sheetDragYRef.current;
		sheetDragYRef.current = 0;
		if (!s.active) {
			if (playerSheetOpen) applySheetTransformDirect(0, true);
			return;
		}
		s.active = false;
		const velocityY = finalY / Math.max(1, performance.now() - s.startTime);
		if (s.axis === "y" && (finalY > 76 || velocityY > .35)) {
			setPlayerSheetOpen(false);
			return;
		}
		applySheetTransformDirect(0, true);
	};
	const handleSheetTouchStart = (e: ReactTouchEvent) => {
		if (e.touches.length !== 1) return;
		beginSheetDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
	};
	const handleSheetTouchMove = (e: ReactTouchEvent) => {
		if (e.touches.length !== 1) return;
		moveSheetDrag(e.touches[0].clientX, e.touches[0].clientY);
	};
	const handleSheetTouchEnd = () => {
		endSheetDrag();
	};
	const handleSheetPointerDown = (e: ReactPointerEvent) => {
		if (e.pointerType === "touch") return;
		beginSheetDrag(e.clientX, e.clientY, e.target);
	};
	const handleSheetPointerMove = (e: ReactPointerEvent) => {
		if (e.pointerType === "touch") return;
		moveSheetDrag(e.clientX, e.clientY);
	};
	const handleSheetPointerUp = (e: ReactPointerEvent) => {
		if (e.pointerType === "touch") return;
		endSheetDrag();
	};
	const setFullBleedMode = (enabled: boolean) => {
		setFullBleedArt(enabled);
		try {
			localStorage.setItem("symphony_player_fullbleed", enabled ? "1" : "0");
		} catch {}
	};
	const handleSongRowTap = useCallback((entryId: string, isActive: boolean, listIds: string[]) => {
		if (smartPick.suppressNextClickRef.current) return;
		if (smartPick.pickMode) {
			smartPick.togglePicked(entryId);
			return;
		}
		if (isActive) {
			setShowArtControls(true);
			setPlayerSheetOpen(true);
		} else onPlayTrack(entryId, listIds, selectedPlaylistId ? { playlistId: selectedPlaylistId } : undefined);
	}, [
		onPlayTrack,
		selectedPlaylistId,
		smartPick.pickMode,
		smartPick.togglePicked,
		smartPick.suppressNextClickRef
	]);
	const handleOpenActionTrack = useCallback((entry: FileEntry) => {
		setActionTrack(entry);
	}, []);
	const renderSongRow = (entry: FileEntry, listIds: string[], showPlayedAt = false) => {
		const meta = getMeta(entry);
		const isActive = currentTrackId === entry.id;
		const resolvedYear = sortState.field === "year" ? resolveAudioYear(entry, meta).year : 0;
		const secondaryCue = sortState.field === "folder" && !(subTab === "folders" && selectedFolder !== null) ? entry.folderPath ? entry.folderPath.split("/").pop() || entry.folderPath : "Internal" : sortState.field === "year" && resolvedYear > 0 ? String(resolvedYear) : sortState.field === "size" ? formatBytes(entry.size) : sortState.field === "dateAdded" ? formatShortAddedDate(meta.addedAt || entry.lastModified) : sortState.field === "plays" && meta.playCount > 0 ? `${meta.playCount}×` : "";
		return <SongRow key={entry.id} entry={entry} meta={meta} listIds={listIds} isActive={isActive} isRowPlaying={isActive && isPlaying} pickMode={smartPick.pickMode} isPicked={smartPick.pickedSet.has(entry.id)} accentLight={theme.accentLight} accentGradientFrom={theme.accentGradientFrom} accentGradientTo={theme.accentGradientTo} accentBorder={theme.accentBorder} accentSoftBg={theme.accentSoftBg} accentRowBg={theme.accentRowBg} accentContrastText={theme.accentContrastText} wallpaperActive={wallpaperActive} ignoreTrackArt={ignoreTrackArt} showPlayedAt={showPlayedAt} secondaryCue={secondaryCue} onRowTap={handleSongRowTap} onOpenOptions={handleOpenActionTrack} onTogglePick={smartPick.togglePicked} onRailTouchStart={smartPick.handleRailTouchStart} onRailMouseDown={smartPick.handleRailMouseDown} onRowTouchStart={smartPick.handleRowTouchStart} onRowTouchEnd={smartPick.handleRowTouchEnd} />;
	};
	return <div className={`relative flex h-full flex-col ${wallpaperActive ? "bg-transparent [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]" : "bg-[#0b0b0e]"}`}>
  <div className={`relative z-30 shrink-0 transition-colors duration-500 ${wallpaperActive ? "" : "border-b border-zinc-800/70 bg-[#121216]"}`} style={wallpaperActive ? { background: `linear-gradient(180deg, ${theme.headerBg} 0%, rgba(0, 0, 0, 0.14) 100%)` } : undefined}>
    <div className={`flex items-center justify-between pt-3 pb-2 ${isPcLayout ? "mx-auto w-full max-w-7xl px-6" : "px-4"}`}>
      <h1 className="truncate font-display text-xl font-bold tracking-tight text-white">Fang of Justice</h1>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" onClick={() => {
								handleBackFromSubList();
								setSubTab((t) => t === "search" ? "songs" : "search");
							}} aria-label="Search tracks" title="Search" className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${subTab === "search" ? "" : "text-zinc-200 hover:bg-white/10 hover:text-white"}`} style={subTab === "search" ? {
								backgroundColor: theme.accentSoftBg,
								color: theme.accentLight
							} : undefined}>
          <Search className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => setShowPlayerSettings(true)} aria-label="Player settings" title="Player Settings" className="relative flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 transition-colors hover:bg-white/10 hover:text-white">
          <Settings className={`h-5 w-5 ${scanningPhone ? "animate-spin" : ""}`} />
          {(sleepTimerRemainingSec !== null || smartPick.pickMode) && <span aria-hidden="true" className="absolute right-2 top-2 h-2 w-2 rounded-full" style={{ backgroundColor: theme.accentLight }} />}
        </button>
      </div>
    </div>
    <div ref={tabBarRef} className={`no-scrollbar relative flex items-center gap-1 overflow-x-auto pb-2.5 ${isPcLayout ? "mx-auto w-full max-w-7xl px-6" : "px-3"}`}>
      <div ref={pillRef} aria-hidden="true" className="pointer-events-none absolute top-0 bottom-2.5 rounded-full shadow-sm" style={{
							left: pillMetrics.left,
							width: pillMetrics.width,
							opacity: pillMetrics.width > 0 && subTab !== "search" ? 1 : 0,
							backgroundImage: accentGradient,
							transition: "left 240ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms cubic-bezier(0.22, 1, 0.36, 1)"
						}} />
      {(
						[
							{
								id: "videos",
								label: "Videos",
								icon: <Film className="h-3.5 w-3.5 shrink-0" />,
								count: videoEntries.length > 0 ? videoEntries.length : undefined
							},
							{
								id: "songs",
								label: "Songs"
							},
							{
								id: "audiobooks",
								label: "Audiobooks",
								icon: <BookOpen className="h-3.5 w-3.5 shrink-0" />
							},
							{
								id: "recent",
								label: "Recent"
							},
							{
								id: "library",
								label: "Playlists"
							},
							{
								id: "folders",
								label: "Folders"
							},
							{
								id: "artists",
								label: "Artists"
							},
							{
								id: "albums",
								label: "Albums"
							},
							{
								id: "queue",
								label: "Queue"
							}
						] as Array<{ id: AudioSubTab; label: string; icon?: ReactNode; count?: number }>
					).map((chip) => {
						const active = subTab === chip.id;
						return <button key={chip.id} ref={(el) => {
								tabButtonRefs.current[chip.id] = el;
							}} type="button" onClick={() => {
								handleBackFromSubList();
								setSubTab(chip.id);
							}} className={`relative z-10 flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm whitespace-nowrap transition-colors ${active ? "font-semibold" : "font-medium text-zinc-200 hover:text-white"}`} style={active ? { color: theme.accentContrastText } : undefined}>
        {chip.icon}
        <span>
          {chip.label}
        </span>
        {chip.count !== undefined && <span className={`font-mono text-[11px] tabular-nums ${active ? "opacity-80" : "text-zinc-400"}`}>
          {chip.count}
        </span>}
      </button>;
					})}
    </div>
  </div>
  {audioEntries.length === 0 && videoEntries.length === 0 ? libraryHydrating ? <div className="flex flex-1 flex-col overflow-hidden px-4 py-3">
    <div className={isPcLayout ? "mx-auto w-full max-w-6xl xl:max-w-7xl space-y-2" : "mx-auto w-full max-w-3xl space-y-2"}>
      {[
						0,
						1,
						2,
						3,
						4,
						5
					].map((idx) => <div key={idx} className="flex min-h-[64px] items-center gap-3 rounded-xl px-3 py-2 opacity-60 animate-pulse">
        <div className="h-11 w-11 shrink-0 rounded-lg bg-zinc-800/80" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-2/5 rounded bg-zinc-800/80" />
          <div className="h-2.5 w-1/4 rounded bg-zinc-900/90" />
        </div>
      </div>)}
    </div>
  </div> : <div className="steady-scroll flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-24 text-center">
    <div className={`max-w-md space-y-4 rounded-2xl border border-zinc-800/80 p-6 ${wallpaperActive ? "bg-black/80" : "bg-zinc-950/90"}`}>
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl" style={{
								backgroundColor: theme.accentSoftBg,
								color: theme.accentLight
							}}>
        <FolderOpen className="h-7 w-7" />
      </div>
      <h2 className="font-display text-xl font-semibold text-white">Fang of Justice</h2>
      <p className="text-sm leading-relaxed text-zinc-400">Tap Scan to automatically add all songs on your phone in internal folder order, or upload music folders while keeping every file inside its folder.</p>
      <button type="button" onClick={() => void onScanPhoneSongs(() => {
								var _phoneFolderScanInput;
								return (_phoneFolderScanInput = phoneFolderScanInputRef.current) === null || _phoneFolderScanInput === undefined ? undefined : _phoneFolderScanInput.click();
							})} disabled={scanningPhone} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold hover:opacity-95 disabled:opacity-60 transition-opacity" style={{
								backgroundImage: accentGradient,
								color: theme.accentContrastText
							}}>
        <RefreshCw className={`h-4 w-4 ${scanningPhone ? "animate-spin" : ""}`} />
        <span>
          {scanningPhone ? "Scanning Phone Songs..." : "Scan All Phone Songs"}
        </span>
      </button>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => {
									var _uploadFolderInputRef;
									uploadTargetFolderRef.current = undefined;
									(_uploadFolderInputRef = uploadFolderInputRef.current) === null || _uploadFolderInputRef === undefined || _uploadFolderInputRef.click();
								}} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 text-xs font-medium text-zinc-100 hover:bg-zinc-800">
          <FolderOpen className="h-4 w-4 text-amber-400" />
          <span>Upload Folder</span>
        </button>
        <button type="button" onClick={() => {
									var _audiobookUploadInput;
									uploadTargetFolderRef.current = undefined;
									(_audiobookUploadInput = audiobookUploadInputRef.current) === null || _audiobookUploadInput === undefined || _audiobookUploadInput.click();
								}} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 text-xs font-medium text-zinc-100 hover:bg-zinc-800">
          <Upload className="h-4 w-4 text-orange-400" />
          <span>Upload Files</span>
        </button>
      </div>
      <button type="button" onClick={onOpenPermissions} className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-zinc-200">
        <span>
          {hasLiveFolder ? "Manage Storage Permissions" : "Storage & Permissions"}
        </span>
      </button>
    </div>
  </div> : subTab === "search" ? <div className={`steady-scroll relative flex-1 overflow-y-auto ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
    <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl px-4" : "mx-auto max-w-3xl"}>
      <div className={`sticky top-0 z-10 border-b border-zinc-800/70 px-4 py-3 ${wallpaperActive ? "bg-black/80" : "bg-[#0b0b0e]/95"}`}>
        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search songs, artists, albums, genres, folders..." autoFocus className="min-h-[44px] w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
          {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search" className="text-zinc-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>
      <div className="divide-y divide-zinc-900">
        {visibleSongs.map((e) => renderSongRow(e, visibleSongIds))}
      </div>
    </div>
  </div> : isInsideSubList ? <div onTouchStart={handleSubListTouchStart} onTouchEnd={handleSubListTouchEnd} className={`steady-scroll relative flex-1 overflow-y-auto ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
    <div className={isPcLayout ? "mx-auto flex max-w-6xl xl:max-w-7xl flex-col px-4" : "flex flex-col"}>
      <div className={`sticky top-0 z-20 border-b border-zinc-800/70 px-4 py-3 ${wallpaperActive ? "bg-black/80" : "bg-[#0b0b0e]/95"}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" onClick={handleBackFromSubList} aria-label="Back" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-200 hover:bg-zinc-800">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-semibold text-white">
                {currentSubListTitle}
              </h2>
              <p className="font-mono text-xs text-zinc-400">
                {visibleSongs.length}
                {(() => {
					const openPl = selectedPlaylistId ? playlists.find((p) => p.id === selectedPlaylistId) : null;
					return openPl && isAudiobookPlaylistItem(openPl) ? (visibleSongs.length === 1 ? " audiobook · " : " audiobooks · ") : (visibleSongs.length === 1 ? " track · " : " tracks · ");
				})()}
                {formatDuration(visibleSongs.reduce((s, e) => s + getMeta(e).duration, 0))}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {(() => {
				const openPl = selectedPlaylistId ? playlists.find((p) => p.id === selectedPlaylistId) : null;
				if (!openPl || openPl.isSmart || (!isAudiobookPlaylistItem(openPl) && subTab !== "audiobooks") || audiobookEntries.length === 0) return null;
				return <button type="button" onClick={() => {
					setAddBooksPlaylistSearch("");
					setAddBooksPlaylistPickIds({});
					setAddBooksToPlaylistId(openPl.id);
				}} className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25">
              <Plus className="h-3.5 w-3.5" />
              <span>Add Books</span>
            </button>;
			})()}
            {selectedSmartGroup && <button type="button" onClick={() => onSaveSmartPlaylists([{
											name: formatSmartPlaylistName(selectedSmartGroup.groupBy, selectedSmartGroup.label),
											trackIds: visibleSongs.map((s) => s.id),
											smartRule: {
												groupBy: selectedSmartGroup.groupBy,
												value: selectedSmartGroup.key
											}
										}])} aria-label={selectedSmartGroupSaved ? "Sync Smart Playlist" : "Save Smart Playlist"} className={`flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${selectedSmartGroupSaved ? "border-violet-500/40 bg-violet-500/15 text-violet-300" : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"}`}>
              {selectedSmartGroupSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
              <span>
                {selectedSmartGroupSaved ? "Saved" : "Save"}
              </span>
            </button>}
            {subTab === "folders" && selectedFolder !== null && <button type="button" onClick={() => {
											var _audiobookUploadInput2;
											uploadTargetFolderRef.current = selectedFolder;
											(_audiobookUploadInput2 = audiobookUploadInputRef.current) === null || _audiobookUploadInput2 === undefined || _audiobookUploadInput2.click();
										}} title={`Upload songs into ${selectedFolder}`} className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25">
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Here</span>
            </button>}
            {visibleSongs.length > 0 && <button type="button" onClick={() => onPlayTrack(visibleSongs[0].id, visibleSongIds, selectedPlaylistId ? { playlistId: selectedPlaylistId } : undefined)} aria-label="Play all" title="Play all" className="flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold" style={{
				backgroundImage: accentGradient,
				color: theme.accentContrastText
			}}>
              <Play className="h-3.5 w-3.5" />
              <span>Play</span>
            </button>}
            <button type="button" onClick={() => {
											if (visibleSongs.length === 0) return;
											onPlayTrack(visibleSongs[Math.floor(Math.random() * visibleSongs.length)].id, visibleSongIds, selectedPlaylistId ? { playlistId: selectedPlaylistId } : undefined);
										}} aria-label="Shuffle play" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-300 hover:bg-zinc-800 hover:text-white">
              <Shuffle className="h-5 w-5" />
            </button>
            <SortControl value={sortState} onChange={handleSortChange} options={[
											"folder",
											"alpha",
											"dateAdded",
											"year",
											"size",
											"plays"
										]} accent="amber" compact />
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search in this list..." className="min-h-[40px] w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
          {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search" className="text-zinc-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>
      <div className="divide-y divide-zinc-900/90">
        {visibleSongs.length === 0 ? <p className="px-6 py-12 text-center text-sm text-zinc-500">No matching songs in this view.</p> : visibleSongs.map((entry) => renderSongRow(entry, visibleSongIds, activeFilter === "recent-played"))}
      </div>
    </div>
  </div> : <div ref={pagerViewportRef} onTouchStart={handlePagerTouchStart} onTouchMove={handlePagerTouchMove} onTouchEnd={handlePagerTouchEnd} onTouchCancel={handlePagerTouchEnd} className="relative flex-1 overflow-hidden">
    <div ref={pagerTrackRef} className="flex h-full w-full will-change-transform" style={{
						transform: `translate3d(-${activePagerIndex * 100}%, 0, 0)`,
						transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)"
					}}>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 0) <= 1 && <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl px-4" : "mx-auto max-w-3xl"}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Saved Videos</h2>
              <p className="font-mono text-xs text-zinc-400">
                {videoEntries.length}
                {" "}
                {videoEntries.length === 1 ? "video" : "videos"}
                {" added by you"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input ref={videoUploadInputRef} type="file" accept={`${VIDEO_FILE_ACCEPT},.srt,.vtt,.ass,.ssa`} multiple onChange={(e) => {
												if (e.target.files && e.target.files.length > 0) {
													onUploadAudioFiles(e.target.files, undefined, { allowVideos: true });
													e.target.value = "";
												}
											}} className="hidden" />
              <button type="button" onClick={() => {
												var _videoUploadInputRef$;
												return (_videoUploadInputRef$ = videoUploadInputRef.current) === null || _videoUploadInputRef$ === undefined ? undefined : _videoUploadInputRef$.click();
											}} className="flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold" style={{
												backgroundImage: accentGradient,
												color: theme.accentContrastText
											}}>
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Video / Subtitles</span>
              </button>
            </div>
          </div>
          {videoEntries.length === 0 ? <div className="px-6 py-16 text-center">
            <Film className="mx-auto h-10 w-10 text-zinc-600" />
            <p className="mt-3 text-sm text-zinc-300">No uploaded videos yet.</p>
            <p className="mt-1 text-xs text-zinc-500">Only songs auto-scan from your folders — upload the videos you want saved here.</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button type="button" onClick={() => {
													var _videoUploadInputRef$2;
													return (_videoUploadInputRef$2 = videoUploadInputRef.current) === null || _videoUploadInputRef$2 === undefined ? undefined : _videoUploadInputRef$2.click();
												}} className="rounded-xl px-4 py-2 text-xs font-semibold" style={{
													backgroundImage: accentGradient,
													color: theme.accentContrastText
												}}>Upload Video & Subtitles</button>
            </div>
          </div> : <div className={isPcLayout ? "grid grid-cols-1 gap-3 p-4 xl:grid-cols-2" : "space-y-0.5 px-1 py-1.5"}>
            {sortedVideoEntries.map((vid) => {
										const isPicked = smartPick.pickedSet.has(vid.id);
										const vMeta = videoMetaMap[vid.id];
										const vProg = videoProgressMap[vid.id];
										const vPct = vProg && vProg.duration > 0 ? Math.min(100, Math.max(0, Math.round((vProg.currentTime / vProg.duration) * 100))) : 0;
										const cleanTitle = vid.name.replace(/\.[^.]+$/, "");
										const shortSide = vMeta?.videoWidth && vMeta?.videoHeight ? Math.min(vMeta.videoWidth, vMeta.videoHeight) : vMeta?.videoHeight || vMeta?.videoWidth || 0;
										const resLabel = shortSide > 0 ? `${shortSide}P` : "";
										const durLabel = vMeta?.duration && vMeta.duration > 0 ? formatDuration(vMeta.duration) : "";
										const resumeLabel = vProg && vProg.currentTime >= 3 ? `Resume ${formatDuration(vProg.currentTime)}` : "";
										const videoSubline = [resLabel, durLabel || `${vid.extension.toUpperCase()} · ${formatBytes(vid.size)}`, resumeLabel].filter(Boolean).join(" · ");
										return <div key={vid.id} data-pick-id={vid.id} onTouchStart={(e) => smartPick.handleRowTouchStart(vid.id, e)} onTouchEnd={smartPick.handleRowTouchEnd} onTouchCancel={smartPick.handleRowTouchEnd} className={`lightweight-row flex min-h-[76px] w-full items-center gap-2.5 rounded-2xl px-3 py-2 transition-colors ${isPcLayout ? "border border-white/10 bg-zinc-950/50" : ""} ${smartPick.pickMode ? "select-none" : ""} ${isPicked ? "" : "hover:bg-white/10"}`} style={isPicked ? { backgroundColor: theme.accentSoftBg } : undefined}>
              {smartPick.pickMode && <div data-pick-rail="true" role="checkbox" aria-checked={isPicked} aria-label={`Select ${vid.name}`} onTouchStart={(e) => smartPick.handleRailTouchStart(vid.id, e)} onMouseDown={(e) => smartPick.handleRailMouseDown(vid.id, e)} onClick={(e) => {
													e.stopPropagation();
													smartPick.togglePicked(vid.id);
												}} style={{ touchAction: "none" }} className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg border transition-colors" style={isPicked ? {
														backgroundColor: theme.accentLight,
														borderColor: theme.accentLight,
														color: theme.accentContrastText
													} : {
														borderColor: "rgba(255,255,255,0.28)",
														backgroundColor: "rgba(0,0,0,0.35)"
													}}>
                  {isPicked && <Check className="h-4 w-4 stroke-[3]" />}
                </span>
              </div>}
              <button type="button" onClick={() => {
													if (smartPick.suppressNextClickRef.current) return;
													if (smartPick.pickMode) {
														smartPick.togglePicked(vid.id);
														return;
													}
													onPauseAudio();
													setPlayingVideoEntry(vid);
												}} className="flex min-w-0 flex-1 items-center gap-4 text-left focus:outline-none">
                <div className="relative flex h-[64px] w-[114px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900/90" style={{ color: theme.accentLight }}>
                  {(vMeta === null || vMeta === undefined ? undefined : vMeta.coverUrl) ? <img src={vMeta.coverUrl} alt={cleanTitle} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Film className="h-5 w-5" />}
                  {vPct > 0 && <div className="absolute inset-x-0 bottom-0 h-1 bg-black/70">
                    <div className="h-full" style={{ width: `${vPct}%`, backgroundColor: theme.accentLight }} />
                  </div>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-[15px] font-semibold leading-snug ${isPicked ? "" : "text-white"}`} style={isPicked ? { color: theme.accentLight } : undefined}>
                    {cleanTitle}
                  </p>
                  <p className="mt-1 truncate text-xs font-medium tabular-nums text-zinc-300/80">
                    {videoSubline}
                  </p>
                </div>
              </button>
            </div>;
									})}
          </div>}
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 1) <= 1 && <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl px-4" : "mx-auto max-w-3xl"}>
          {songEntries.length === 0 ? <div className="px-6 py-16 text-center">
            <Music className="mx-auto h-10 w-10 text-zinc-600" />
            <p className="mt-3 text-sm text-zinc-300">
              {audioEntries.length > 0 ? "All tracks are currently inside Audiobooks." : "No audio tracks loaded yet."}
            </p>
            <button type="button" onClick={onOpenPermissions} className="mt-4 rounded-xl bg-gradient-to-r from-[#f97316] to-[#f59e0b] px-4 py-2 text-xs font-semibold text-zinc-950">Allow Music & Internal Files</button>
          </div> : <div className="divide-y divide-white/[0.06]">
            {visibleSongs.map((entry) => renderSongRow(entry, visibleSongIds))}
          </div>}
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 2) <= 1 && <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl px-4" : "mx-auto max-w-3xl"}>
          <div className={`sticky top-0 z-10 border-b border-white/10 px-4 py-3 ${wallpaperActive ? "bg-black/80" : "bg-[#0b0b0e]/95"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl" style={{
												backgroundColor: theme.accentSoftBg,
												color: theme.accentLight
											}}>
                  <BookOpen className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-white">Audiobooks</h2>
                  <p className="font-mono text-[11px] text-zinc-400">
                    {audiobookEntries.length}
                    {" "}
                    {audiobookEntries.length === 1 ? "audiobook" : "audiobooks"}
                    {autoAudiobookMinMinutes > 0 ? ` · Auto ≥ ${autoAudiobookMinMinutes}m · Hidden from Songs` : " · Manual only · Hidden from Songs"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {ambientAudioConfig && onUpdateAmbientAudioConfig && <button type="button" onClick={() => {
													setAmbienceSearch("");
													setShowAmbienceModal(true);
												}} title="Background Ambience Song Mixer" className={`flex min-h-[36px] max-w-[165px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${ambientAudioConfig.enabled && ambientAudioConfig.trackId ? "border-sky-400/50 bg-sky-500/20 text-sky-200" : "border-white/15 bg-black/40 text-zinc-200 hover:bg-white/10"}`}>
                  <Music className={`h-3.5 w-3.5 shrink-0 ${isAmbientPlaying ? "animate-pulse text-sky-300" : ""}`} />
                  <span className="truncate">
                    {ambientAudioConfig.enabled && ambientAudioConfig.trackId && entryMap[ambientAudioConfig.trackId] ? getMeta(entryMap[ambientAudioConfig.trackId]).title : "Ambience"}
                  </span>
                </button>}
                <button type="button" onClick={cycleAudiobookSpeed} title="Default Audiobook Playback Speed" className="flex min-h-[36px] items-center rounded-full border border-white/15 bg-black/35 px-3 font-mono text-xs font-semibold hover:bg-white/10" style={{ color: theme.accentLight }}>
                  {audiobookSpeed}
                  ×
                </button>
                <button type="button" onClick={() => {
									setNewAudiobookPlaylistName("");
									setNewAudiobookPlaylistSearch("");
									setNewAudiobookPlaylistPickIds({});
									setShowNewAudiobookPlaylistModal(true);
								}} className="flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 text-xs font-semibold text-zinc-100 hover:bg-white/10">
                  <ListPlus className="h-3.5 w-3.5" style={{ color: theme.accentLight }} />
                  <span>New Playlist</span>
                </button>
                {songEntries.length > 0 && onSetTracksAudiobook && <button type="button" onClick={() => {
													setAudiobookPickSearch("");
													setAudiobookPickSelectedIds({});
													setShowAddAudiobookModal(true);
												}} className="flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 text-xs font-semibold text-zinc-100 hover:bg-white/10">
                  <Plus className="h-3.5 w-3.5" style={{ color: theme.accentLight }} />
                  <span>Pick from Songs</span>
                </button>}
                <button type="button" onClick={() => {
													var _manualAudiobookUploa;
													return (_manualAudiobookUploa = manualAudiobookUploadInputRef.current) === null || _manualAudiobookUploa === undefined ? undefined : _manualAudiobookUploa.click();
												}} className="flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold shadow-sm hover:opacity-95" style={{
													backgroundImage: accentGradient,
													color: theme.accentContrastText
												}}>
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Audiobook</span>
                </button>
              </div>
            </div>
            {onChangeAutoAudiobookMin && <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Auto-move uploads:</span>
                {[
									{ mins: 40, label: "40m+" },
									{ mins: 45, label: "45m+" },
									{ mins: 50, label: "50m+" },
									{ mins: 60, label: "60m+" },
									{ mins: 0, label: "Off" }
								].map((preset) => {
									const active = autoAudiobookMinMinutes === preset.mins;
									return <button key={preset.mins} type="button" onClick={() => onChangeAutoAudiobookMin(preset.mins)} className={`min-h-[28px] rounded-lg border px-2.5 font-mono text-[11px] font-semibold transition-colors ${active ? "" : "border-white/10 bg-black/35 text-zinc-300 hover:bg-white/10 hover:text-white"}`} style={active ? {
										backgroundColor: theme.accentSoftBg,
										borderColor: theme.accentBorder,
										color: theme.accentLight
									} : undefined}>
                    {preset.label}
                  </button>;
								})}
              </div>
              {eligibleSongsForAutoAudiobookCount > 0 && onSweepLongTracksToAudiobooks && <button type="button" onClick={() => onSweepLongTracksToAudiobooks(autoAudiobookMinMinutes)} className="flex min-h-[28px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors hover:opacity-95" style={{
									borderColor: theme.accentBorder,
									backgroundColor: theme.accentSoftBg,
									color: theme.accentLight
								}}>
                <BookOpen className="h-3 w-3" />
                <span>
                  Move {eligibleSongsForAutoAudiobookCount} {eligibleSongsForAutoAudiobookCount === 1 ? "song" : "songs"} ({autoAudiobookMinMinutes}m+)
                </span>
              </button>}
            </div>}
          </div>
          {audiobookEntries.length === 0 ? <div className="space-y-6 px-4 py-8">
            {audiobookPlaylists.length > 0 && <div className="space-y-2.5 rounded-2xl border border-white/10 bg-black/30 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListMusic className="h-4 w-4" style={{ color: theme.accentLight }} />
                  <h3 className="font-display text-sm font-semibold text-white">Audiobook Playlists</h3>
                  <span className="font-mono text-[11px] text-zinc-400">({audiobookPlaylists.length})</span>
                </div>
                <button type="button" onClick={() => {
									setNewAudiobookPlaylistName("");
									setNewAudiobookPlaylistSearch("");
									setNewAudiobookPlaylistPickIds({});
									setShowNewAudiobookPlaylistModal(true);
								}} className="flex min-h-[32px] items-center gap-1 rounded-lg border border-white/15 bg-black/40 px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/10">
                  <Plus className="h-3.5 w-3.5" style={{ color: theme.accentLight }} />
                  <span>New Playlist</span>
                </button>
              </div>
              <div className="divide-y divide-white/5">
                {audiobookPlaylists.map((pl) => <div key={`ab-empty-pl-${pl.id}`} className="flex min-h-[52px] items-center justify-between gap-2 py-1.5">
                  <button type="button" onClick={() => setSelectedPlaylistId(pl.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-900">
                      <ListMusic className="h-4 w-4" style={{ color: theme.accentLight }} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{pl.name}</p>
                      <p className="font-mono text-[11px] text-zinc-400">0 audiobooks</p>
                    </div>
                  </button>
                  <button type="button" onClick={() => onDeletePlaylist(pl.id)} aria-label={`Delete playlist ${pl.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-red-400">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>)}
              </div>
            </div>}
            <div className="px-2 py-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl" style={{
												backgroundColor: theme.accentSoftBg,
												color: theme.accentLight
											}}>
                <BookOpen className="h-7 w-7" />
              </div>
              <h3 className="mt-4 font-display text-base font-semibold text-white">No Audiobooks Added Yet</h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-400">
                {autoAudiobookMinMinutes > 0 ? `Uploaded audio files ${autoAudiobookMinMinutes} minutes or longer are automatically placed here and hidden from normal Songs. You can also upload files directly or pick existing tracks from Songs.` : "Upload an audiobook file here or pick existing tracks from Songs — anything added here will stay hidden from the normal song player."}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {songEntries.length > 0 && onSetTracksAudiobook && <button type="button" onClick={() => {
														setAudiobookPickSearch("");
														setAudiobookPickSelectedIds({});
														setShowAddAudiobookModal(true);
													}} className="flex min-h-[42px] items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-100 hover:bg-zinc-800">
                  <Plus className="h-4 w-4" style={{ color: theme.accentLight }} />
                  <span>Pick from Songs</span>
                </button>}
                <button type="button" onClick={() => {
														var _manualAudiobookUploa2;
														return (_manualAudiobookUploa2 = manualAudiobookUploadInputRef.current) === null || _manualAudiobookUploa2 === undefined ? undefined : _manualAudiobookUploa2.click();
													}} className="flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold" style={{
														backgroundImage: accentGradient,
														color: theme.accentContrastText
													}}>
                  <Upload className="h-4 w-4" />
                  <span>Upload Audiobook</span>
                </button>
                <button type="button" onClick={onOpenPermissions} className="flex min-h-[42px] items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                  <FolderOpen className="h-4 w-4" />
                  <span>Manage Storage</span>
                </button>
              </div>
            </div>
          </div> : <div className="space-y-4 p-4">
            <div className={`rounded-2xl border border-white/10 p-3.5 ${wallpaperActive ? "bg-black/75" : "bg-zinc-950/70"}`}>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListMusic className="h-4 w-4" style={{ color: theme.accentLight }} />
                  <h3 className="font-display text-sm font-semibold text-white">Audiobook Playlists</h3>
                  <span className="font-mono text-[11px] text-zinc-400">({audiobookPlaylists.length})</span>
                </div>
                <button type="button" onClick={() => {
									setNewAudiobookPlaylistName("");
									setNewAudiobookPlaylistSearch("");
									setNewAudiobookPlaylistPickIds({});
									setShowNewAudiobookPlaylistModal(true);
								}} className="flex min-h-[32px] items-center gap-1 rounded-lg border border-white/15 bg-black/45 px-2.5 text-xs font-semibold text-zinc-100 hover:bg-white/10">
                  <Plus className="h-3.5 w-3.5" style={{ color: theme.accentLight }} />
                  <span>Create Playlist</span>
                </button>
              </div>
              {audiobookPlaylists.length === 0 ? <p className="text-xs text-zinc-400">Group chapters, series, or long listens into playlists tailored for Audiobooks.</p> : <div className="divide-y divide-white/5">
                {audiobookPlaylists.map((pl) => {
									const resolved = resolvePlaylistEntries(pl);
									const resolvedIds = resolved.map((e) => e.id);
									const totalDur = resolved.reduce((acc, e) => acc + (getMeta(e).duration || 0), 0);
									const firstCover = resolved.map((e) => getMeta(e).coverUrl).find(Boolean);
									return <div key={`ab-pl-${pl.id}`} className="flex min-h-[58px] items-center gap-2.5 py-1.5">
                  <button type="button" onClick={() => setSelectedPlaylistId(pl.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 text-left hover:bg-white/5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
                      {!ignoreTrackArt && firstCover ? <img src={firstCover} alt={pl.name} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <ListMusic className="h-5 w-5" style={{ color: theme.accentLight }} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">{pl.name}</p>
                      <p className="truncate font-mono text-[11px] text-zinc-400">
                        {resolved.length} {resolved.length === 1 ? "audiobook" : "audiobooks"}
                        {totalDur > 0 ? ` · ${formatDuration(totalDur)}` : ""}
                      </p>
                    </div>
                  </button>
                  <button type="button" onClick={() => {
										setAddBooksPlaylistSearch("");
										setAddBooksPlaylistPickIds({});
										setAddBooksToPlaylistId(pl.id);
									}} aria-label={`Add audiobooks to ${pl.name}`} title="Add audiobooks" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/35 text-zinc-200 hover:bg-white/10">
                    <Plus className="h-4 w-4" />
                  </button>
                  <button type="button" disabled={resolvedIds.length === 0} onClick={() => {
										if (resolvedIds.length > 0) onPlayTrack(resolvedIds[0], resolvedIds, { playlistId: pl.id });
									}} aria-label={`Play ${pl.name}`} title="Play audiobook playlist" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-35" style={{
										backgroundColor: theme.accentSoftBg,
										color: theme.accentLight
									}}>
                    <Play className="ml-0.5 h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => onDeletePlaylist(pl.id)} aria-label={`Delete playlist ${pl.name}`} title="Delete playlist" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-red-400">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>;
								})}
              </div>}
            </div>
            {continueListeningAudiobook && (() => {
										const { entry, meta } = continueListeningAudiobook;
										const isActive = currentTrackId === entry.id;
										const totalSec = isActive && duration > 0 ? duration : meta.duration || 0;
										const posSec = isActive ? currentTime : Math.max(0, meta.resumePositionSec || 0);
										const pct = totalSec > 0 ? Math.min(100, Math.round(posSec / totalSec * 100)) : 0;
										const remainingSec = Math.max(0, totalSec - posSec);
										return <div className={`rounded-2xl border p-4 shadow-lg ${wallpaperActive ? "bg-black/80" : "bg-gradient-to-br from-zinc-900/95 via-zinc-900/95 to-zinc-950"}`} style={{ borderColor: theme.accentBorder }}>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest" style={{ color: theme.accentLight }}>Continue Listening</span>
                <span className="font-mono text-[11px] text-zinc-400">
                  {remainingSec > 0 ? `${formatDuration(remainingSec)} left` : ""}
                  {" ·"}
                  {" "}
                  {audiobookSpeed}
                  ×
                </span>
              </div>
              <div className="flex items-center gap-3.5">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900 shadow">
                  {!ignoreTrackArt && meta.coverUrl ? <img src={meta.coverUrl} alt={meta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <BookOpen className="h-7 w-7" style={{ color: theme.accentLight }} />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-white">
                    {meta.title}
                  </p>
                  <p className="truncate text-xs text-zinc-300/80">
                    {meta.artist}
                    {meta.bookmarks && meta.bookmarks.length > 0 ? ` · ${meta.bookmarks.length} bookmark${meta.bookmarks.length === 1 ? "" : "s"}` : ""}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                      <div className="h-full rounded-full" style={{
																			width: `${pct}%`,
																			backgroundImage: accentGradient
																		}} />
                    </div>
                    <span className="font-mono text-[10px] font-semibold" style={{ color: theme.accentLight }}>
                      {pct}
                      %
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-3.5 flex items-center gap-2">
                <button type="button" onClick={() => {
															if (isActive) onTogglePlayPause();
															else onPlayTrack(entry.id, audiobookQueueIds);
														}} className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold" style={{
															backgroundImage: accentGradient,
															color: theme.accentContrastText
														}}>
                  {isActive && isPlaying ? <>
                    <Pause className="h-4 w-4" />
                    <span>
                      Pause (
                      {formatDuration(posSec)}
                      )
                    </span>
                  </> : <>
                    <Play className="h-4 w-4" />
                    <span>
                      {posSec > 0 ? `Resume at ${formatDuration(posSec)}` : "Start Listening"}
                    </span>
                  </>}
                </button>
                <button type="button" onClick={() => onPlayTrack(entry.id, audiobookQueueIds, { restart: true })} title="Restart from beginning" aria-label="Restart from beginning" className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-black/35 px-3 text-xs font-medium text-zinc-200 hover:bg-white/10">
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restart</span>
                </button>
              </div>
            </div>;
									})()}
            <div className="divide-y divide-white/5 overflow-hidden rounded-2xl border border-white/10 bg-black/25">
              {audiobookEntries.map((entry) => {
											var _meta$bookmarks;
											const meta = getMeta(entry);
											const isActive = currentTrackId === entry.id;
											const isPicked = smartPick.pickedSet.has(entry.id);
											const totalSec = isActive && duration > 0 ? duration : meta.duration || 0;
											const posSec = isActive ? currentTime : Math.max(0, meta.resumePositionSec || 0);
											const pct = meta.completed ? 100 : totalSec > 0 ? Math.min(100, Math.round(posSec / totalSec * 100)) : 0;
											const bookmarkCount = ((_meta$bookmarks = meta.bookmarks) === null || _meta$bookmarks === undefined ? undefined : _meta$bookmarks.length) || 0;
											return <div key={`book-${entry.id}`} data-pick-id={entry.id} onTouchStart={(e) => smartPick.handleRowTouchStart(entry.id, e)} onTouchEnd={smartPick.handleRowTouchEnd} onTouchCancel={smartPick.handleRowTouchEnd} className={`flex min-h-[76px] items-center gap-2.5 px-3 py-2.5 transition-colors ${smartPick.pickMode ? "select-none" : ""} ${isPicked || isActive ? "" : "hover:bg-white/5"}`} style={isPicked ? { backgroundColor: theme.accentSoftBg } : isActive ? { backgroundColor: theme.accentRowBg } : undefined}>
                {smartPick.pickMode && <div data-pick-rail="true" role="checkbox" aria-checked={isPicked} aria-label={`Select ${meta.title}`} onTouchStart={(e) => smartPick.handleRailTouchStart(entry.id, e)} onMouseDown={(e) => smartPick.handleRailMouseDown(entry.id, e)} onClick={(e) => {
															e.stopPropagation();
															smartPick.togglePicked(entry.id);
														}} style={{ touchAction: "none" }} className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg border transition-colors" style={isPicked ? {
																backgroundColor: theme.accentLight,
																borderColor: theme.accentLight,
																color: theme.accentContrastText
															} : {
																borderColor: "rgba(255,255,255,0.28)",
																backgroundColor: "rgba(0,0,0,0.35)"
															}}>
                    {isPicked && <Check className="h-4 w-4 stroke-[3]" />}
                  </span>
                </div>}
                <button type="button" onClick={() => {
															if (smartPick.suppressNextClickRef.current) return;
															if (smartPick.pickMode) {
																smartPick.togglePicked(entry.id);
																return;
															}
															if (isActive) {
																setShowArtControls(true);
																setPlayerSheetOpen(true);
															} else onPlayTrack(entry.id, audiobookQueueIds);
														}} className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none">
                  <div className="relative flex h-13 w-13 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
                    {!ignoreTrackArt && meta.coverUrl ? <img src={meta.coverUrl} alt={meta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <BookOpen className={`h-5 w-5 ${isActive ? "opacity-30" : ""}`} style={{ color: theme.accentLight }} />}
                    {isActive && <span aria-hidden="true" className="absolute inset-0 flex items-end justify-center gap-[3px] bg-black/50 pb-2.5">
                      <span className={`w-[3px] rounded-full ${isPlaying ? "h-4 eq-bar-1" : "h-2 opacity-80"}`} style={{ backgroundColor: theme.accentLight }} />
                      <span className={`w-[3px] rounded-full ${isPlaying ? "h-5 eq-bar-2" : "h-3.5 opacity-80"}`} style={{ backgroundColor: theme.accentGradientFrom }} />
                      <span className={`w-[3px] rounded-full ${isPlaying ? "h-3.5 eq-bar-3" : "h-1.5 opacity-80"}`} style={{ backgroundColor: theme.accentGradientTo }} />
                    </span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-[15px] font-medium ${isActive || isPicked ? "" : "text-white"}`} style={isActive || isPicked ? { color: theme.accentLight } : undefined}>
                      {meta.title}
                    </p>
                    <p className="truncate font-mono text-[11px] text-zinc-400">
                      {formatDuration(totalSec)}
                      {meta.completed ? " · Finished" : posSec > 0 ? ` · ${pct}% (${formatDuration(posSec)})` : " · Unstarted"}
                      {bookmarkCount > 0 ? ` · ${bookmarkCount} bm` : ""}
                    </p>
                    {(posSec > 0 || meta.completed) && <div className="mt-1.5 h-1 w-full max-w-[200px] overflow-hidden rounded-full bg-white/10">
                      <div className={`h-full rounded-full ${meta.completed ? "bg-emerald-400" : ""}`} style={{
																			width: `${pct}%`,
																			backgroundImage: meta.completed ? undefined : accentGradient
																		}} />
                    </div>}
                  </div>
                </button>
                {!smartPick.pickMode && <>
                  <button type="button" data-no-longpress="true" onClick={() => {
															if (isActive) onTogglePlayPause();
															else onPlayTrack(entry.id, audiobookQueueIds);
														}} aria-label={isActive && isPlaying ? "Pause" : "Resume or play"} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors" style={{
															backgroundColor: theme.accentSoftBg,
															color: theme.accentLight
														}}>
                    {isActive && isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
                  </button>
                  <button type="button" data-no-longpress="true" onClick={() => setActionTrack(entry)} aria-label={`Options for ${meta.title}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 hover:text-white">
                    <Ellipsis className="h-5 w-5" />
                  </button>
                </>}
              </div>;
										})}
            </div>
          </div>}
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 3) <= 1 && <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl px-4" : "mx-auto max-w-3xl"}>
          <div className={`sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3 ${wallpaperActive ? "bg-black/80" : "bg-[#0b0b0e]/95"}`}>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl" style={{
												backgroundColor: theme.accentSoftBg,
												color: theme.accentLight
											}}>
                <History className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-white">Recently Played</h2>
                <p className="font-mono text-xs text-zinc-400">
                  {recentlyPlayedTracks.length}
                  {" "}
                  {recentlyPlayedTracks.length === 1 ? "track" : "tracks"}
                  {" sorted by last played"}
                </p>
              </div>
            </div>
            {recentlyPlayedTracks.length > 0 && <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => {
													const ids = recentlyPlayedTracks.map((r) => r.entry.id);
													if (ids.length > 0) onPlayTrack(ids[0], ids);
												}} className="flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold" style={{
													backgroundImage: accentGradient,
													color: theme.accentContrastText
												}}>
                <Play className="h-3.5 w-3.5" />
                <span>Play</span>
              </button>
              <button type="button" onClick={() => {
													const ids = recentlyPlayedTracks.map((r) => r.entry.id);
													if (ids.length === 0) return;
													onPlayTrack(ids[Math.floor(Math.random() * ids.length)], ids);
												}} aria-label="Shuffle recently played" title="Shuffle" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/35 text-zinc-200 hover:bg-white/15">
                <Shuffle className="h-4 w-4" />
              </button>
              <button type="button" onClick={onClearRecentlyPlayed} aria-label="Clear recently played history" title="Clear history" className="flex min-h-[36px] items-center gap-1 rounded-full border border-white/15 bg-black/35 px-3 text-xs font-medium text-zinc-300 hover:border-red-500/40 hover:text-red-300">
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            </div>}
          </div>
          {recentlyPlayedTracks.length === 0 ? <div className="px-6 py-16 text-center">
            <History className="mx-auto h-10 w-10 text-zinc-600" />
            <p className="mt-3 text-sm font-medium text-zinc-200">No recently played songs yet</p>
            <p className="mt-1 text-xs text-zinc-400">Play any track in Fang of Justice and it will appear here in chronological order.</p>
            <button type="button" onClick={() => setSubTab("songs")} className="mt-4 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800">Browse All Songs</button>
          </div> : <div className="divide-y divide-white/5">
            {recentlyPlayedTracks.map(({ entry }) => renderSongRow(entry, recentlyPlayedIds, true))}
          </div>}
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 4) <= 1 && <div className={isPcLayout ? "mx-auto grid max-w-6xl xl:max-w-7xl grid-cols-1 gap-6 px-6 py-4 xl:grid-cols-12" : "mx-auto max-w-3xl divide-y divide-zinc-900/70"}>
          <div className={isPcLayout ? "space-y-6 xl:col-span-5" : "contents"}>
            <div className={isPcLayout ? "divide-y divide-zinc-900/70 overflow-hidden rounded-2xl border border-zinc-800/70 bg-zinc-950/60 py-1" : "py-1"}>
              {(
												[
													{
														id: "all",
														label: "All songs",
														count: songEntries.length,
														icon: <ListMusic className="h-5 w-5 text-zinc-100" />
													},
													{
														id: "favorites",
														label: "Favorites",
														count: songEntries.filter((e) => getMeta(e).isFavorite).length,
														icon: <Heart className="h-5 w-5 text-zinc-100" />
													},
													{
														id: "recent-added",
														label: "Recently added (7d)",
														count: songEntries.filter((e) => {
															const m = getMeta(e);
															return (m.importedAt ?? m.addedAt ?? e.lastModified ?? 0) >= Date.now() - 6048e5;
														}).length,
														icon: <Clock className="h-5 w-5 text-zinc-100" />
													},
													{
														id: "recent-played",
														label: "Recently played",
														count: songEntries.filter((e) => getMeta(e).lastPlayedAt > 0).length,
														icon: <History className="h-5 w-5 text-zinc-100" />
													},
													{
														id: "most-played",
														label: "Most played",
														count: songEntries.filter((e) => getMeta(e).playCount > 0).length,
														icon: <Flame className="h-5 w-5 text-zinc-100" />
													},
													{
														id: "not-played",
														label: "Not played",
														count: songEntries.filter((e) => getMeta(e).playCount === 0).length,
														icon: <Ban className="h-5 w-5 text-zinc-100" />
													}
												] as Array<{ id: Exclude<LibraryFilter, null>; label: string; count: number; icon: ReactNode }>
											).map((row) => <button key={row.id} type="button" onClick={() => setActiveFilter(row.id)} className="flex min-h-[54px] w-full items-center justify-between px-5 py-2.5 text-left hover:bg-zinc-900/60 transition-colors">
                <div className="flex items-center gap-5">
                  {row.icon}
                  <span className="text-[16px] font-normal text-zinc-100">
                    {row.label}
                  </span>
                </div>
                <span className="font-mono text-xs text-zinc-500">
                  {row.count}
                </span>
              </button>)}
            </div>
            {isPcLayout && <div className="space-y-2 rounded-2xl border border-zinc-800/70 bg-zinc-950/60 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-violet-400">Your playlists</span>
                <button type="button" onClick={() => setShowNewPlaylistModal(true)} className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                  <Plus className="h-3.5 w-3.5 text-violet-400" />
                  <span>New Playlist</span>
                </button>
              </div>
              {playlists.length === 0 ? <p className="py-3 text-xs text-zinc-500">No playlists created yet. Tap New Playlist or Generate Smart Playlists.</p> : <div className="divide-y divide-zinc-900">
                {playlists.map((pl) => {
													var _pl$smartRule;
													const resolvedCount = resolvePlaylistEntries(pl).length;
													const isAbPl = isAudiobookPlaylistItem(pl);
													return <div key={`pc-pl-${pl.id}`} className="flex min-h-[50px] items-center justify-between gap-2">
                  <button type="button" onClick={() => setSelectedPlaylistId(pl.id)} className="flex min-w-0 flex-1 items-center gap-3.5 py-2 text-left hover:text-white">
                    {((_pl$smartRule = pl.smartRule) === null || _pl$smartRule === undefined ? undefined : _pl$smartRule.groupBy) === "recent-added" ? <Clock className="h-4.5 w-4.5 shrink-0 text-amber-300" /> : pl.isSmart ? <Sparkles className="h-4.5 w-4.5 shrink-0 text-violet-400" /> : isAbPl ? <BookOpen className="h-4.5 w-4.5 shrink-0 text-amber-400" /> : <ListMusic className="h-4.5 w-4.5 shrink-0 text-zinc-300" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm text-zinc-100">
                          {pl.name}
                        </span>
                        {isAbPl && <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-amber-300">Audiobook</span>}
                        {(wallpaperConfig?.playlistRules || []).some((r) => r.enabled && r.playlistId === pl.id) && <Wallpaper className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                      </div>
                      {pl.isSmart && pl.smartRule && <span className={`block font-mono text-[10px] uppercase tracking-wider ${pl.smartRule.groupBy === "recent-added" ? "text-amber-300" : "text-violet-400"}`}>
                        {pl.smartRule.groupBy === "recent-added" ? "Auto · Last 7 days" : `Smart · ${pl.smartRule.groupBy}`}
                      </span>}
                    </div>
                    <span className="shrink-0 font-mono text-xs text-zinc-500 tabular-nums">
                      {resolvedCount}
                    </span>
                  </button>
                  {pl.id !== "smart:recent-added-7d" && <button type="button" onClick={() => onDeletePlaylist(pl.id)} aria-label={`Delete playlist ${pl.name}`} className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-zinc-500 hover:text-red-400">
                    <Trash2 className="h-4 w-4" />
                  </button>}
                </div>;
												})}
              </div>}
            </div>}
          </div>
          <div className={isPcLayout ? "space-y-3 rounded-2xl border border-zinc-800/70 bg-zinc-950/60 p-4 xl:col-span-7" : "px-5 py-4 space-y-3"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-violet-400" />
                <span className="text-sm font-semibold text-violet-400">Smart Playlists</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  (
                  {smartGroups.length}
                  )
                </span>
              </div>
              <button type="button" onClick={() => openSmartGenerator(smartGroupBy)} className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-violet-600/20 border border-violet-500/40 px-3 text-xs font-semibold text-violet-200 hover:bg-violet-600/30 transition-colors">
                <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                <span>Generate Smart Playlists</span>
              </button>
            </div>
            <div role="group" aria-label="Group Smart Playlists by" className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
              {(
													[
														{
															id: "artist",
															label: "Artist",
															icon: <User className="h-3.5 w-3.5" />
														},
														{
															id: "album",
															label: "Album",
															icon: <Disc3 className="h-3.5 w-3.5" />
														},
														{
															id: "genre",
															label: "Genre",
															icon: <Tag className="h-3.5 w-3.5" />
														}
													] as Array<{ id: SmartGroupBy; label: string; icon: ReactNode }>
												).map((mode) => {
													const active = smartGroupBy === mode.id;
													return <button key={mode.id} type="button" onClick={() => setSmartGroupBy(mode.id)} className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors ${active ? "bg-violet-600 text-white shadow-sm" : "text-zinc-400 hover:text-zinc-200"}`}>
                {mode.icon}
                <span>
                  {mode.label}
                </span>
              </button>;
												})}
            </div>
            {smartGroups.length === 0 ? <p className="py-2 text-xs text-zinc-500">
              {"Load audio tracks to automatically group Smart Playlists by "}
              {smartGroupBy}
              .
            </p> : <div className="divide-y divide-zinc-900/90 rounded-xl border border-zinc-800/70 bg-zinc-950/60 overflow-hidden">
              {smartGroups.slice(0, 8).map((grp) => {
													const trackIds = grp.entries.map((e) => e.id);
													return <div key={`smart-${grp.groupBy}-${grp.key}`} className="flex min-h-[58px] items-center gap-2.5 px-3 py-2 hover:bg-zinc-900/60 transition-colors">
                <button type="button" onClick={() => setSelectedSmartGroup({
																	groupBy: grp.groupBy,
																	key: grp.key,
																	label: grp.label
																})} className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
                    {!ignoreTrackArt && grp.coverUrl ? <img src={grp.coverUrl} alt={grp.label} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : grp.groupBy === "artist" ? <User className="h-4 w-4 text-violet-300" /> : grp.groupBy === "album" ? <Disc3 className="h-4 w-4 text-violet-300" /> : <Tag className="h-4 w-4 text-violet-300" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-100">
                      {grp.label}
                    </p>
                    <p className="truncate font-mono text-[11px] text-zinc-400">
                      {grp.entries.length}
                      {" "}
                      {grp.entries.length === 1 ? "song" : "songs"}
                      {grp.totalDuration > 0 ? ` · ${formatDuration(grp.totalDuration)}` : ""}
                    </p>
                  </div>
                </button>
                <button type="button" onClick={() => {
																	if (trackIds.length > 0) onPlayTrack(trackIds[0], trackIds);
																}} aria-label={`Play ${grp.label}`} title="Play Smart Playlist" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-600/20 text-violet-300 hover:bg-violet-600 hover:text-white transition-colors">
                  <Play className="ml-0.5 h-4 w-4" />
                </button>
                <button type="button" onClick={() => onSaveSmartPlaylists([{
																	name: formatSmartPlaylistName(grp.groupBy, grp.label),
																	trackIds,
																	smartRule: {
																		groupBy: grp.groupBy,
																		value: grp.key
																	}
																}])} aria-label={grp.savedPlaylist ? `Saved ${grp.label}` : `Save ${grp.label} to Your playlists`} title={grp.savedPlaylist ? "Saved in Your playlists (tap to sync)" : "Save to Your playlists"} className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${grp.savedPlaylist ? "border-violet-500/40 bg-violet-500/15 text-violet-300" : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white"}`}>
                  {grp.savedPlaylist ? <BookmarkCheck className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />}
                </button>
              </div>;
												})}
              {smartGroups.length > 8 && <button type="button" onClick={() => openSmartGenerator(smartGroupBy)} className="flex min-h-[42px] w-full items-center justify-center gap-1.5 text-xs font-medium text-violet-300 hover:bg-zinc-900/80">
                <span>
                  {"View & generate all "}
                  {smartGroups.length}
                  {" "}
                  {smartGroupBy}
                  {" groups"}
                </span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>}
            </div>}
          </div>
          {!isPcLayout && <div className="px-5 py-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-violet-400">Your playlists</span>
              <button type="button" onClick={() => setShowNewPlaylistModal(true)} className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                <Plus className="h-3.5 w-3.5 text-violet-400" />
                <span>New Playlist</span>
              </button>
            </div>
            {playlists.length === 0 ? <p className="py-3 text-xs text-zinc-500">No playlists created yet. Tap New Playlist or Generate Smart Playlists above.</p> : <div className="divide-y divide-zinc-900">
              {playlists.map((pl) => {
												var _pl$smartRule2;
												const resolvedCount = resolvePlaylistEntries(pl).length;
												const isAbPl = isAudiobookPlaylistItem(pl);
												return <div key={pl.id} className="flex min-h-[52px] items-center justify-between gap-2">
                <button type="button" onClick={() => setSelectedPlaylistId(pl.id)} className="flex min-w-0 flex-1 items-center gap-4 py-2 text-left hover:text-white">
                  {((_pl$smartRule2 = pl.smartRule) === null || _pl$smartRule2 === undefined ? undefined : _pl$smartRule2.groupBy) === "recent-added" ? <Clock className="h-5 w-5 shrink-0 text-amber-300" /> : pl.isSmart ? <Sparkles className="h-5 w-5 shrink-0 text-violet-400" /> : isAbPl ? <BookOpen className="h-5 w-5 shrink-0 text-amber-400" /> : <ListMusic className="h-5 w-5 shrink-0 text-zinc-300" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] text-zinc-100">
                        {pl.name}
                      </span>
                      {isAbPl && <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-amber-300">Audiobook</span>}
                    </div>
                    {pl.isSmart && pl.smartRule && <span className={`block font-mono text-[10px] uppercase tracking-wider ${pl.smartRule.groupBy === "recent-added" ? "text-amber-300" : "text-violet-400"}`}>
                      {pl.smartRule.groupBy === "recent-added" ? "Auto · Last 7 days" : `Smart · ${pl.smartRule.groupBy}`}
                    </span>}
                  </div>
                  <span className="shrink-0 font-mono text-xs text-zinc-500">
                    {resolvedCount}
                  </span>
                </button>
                {pl.id !== "smart:recent-added-7d" && <button type="button" onClick={() => onDeletePlaylist(pl.id)} aria-label={`Delete playlist ${pl.name}`} className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-zinc-500 hover:text-red-400">
                  <Trash2 className="h-4 w-4" />
                </button>}
              </div>;
											})}
            </div>}
          </div>}
        </div>}
      </div>
      <div className="flex h-full w-full shrink-0 flex-col overflow-hidden">
        {Math.abs(activePagerIndex - 5) <= 1 && <div className={`flex min-h-0 flex-1 flex-col ${isPcLayout ? "mx-auto w-full max-w-6xl xl:max-w-7xl px-4" : "mx-auto w-full max-w-3xl"}`}>
          <div className="relative shrink-0 border-b border-zinc-800/80 px-5 pt-3.5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                {folderBrowsePath ? <button type="button" onClick={() => {
															const parent = folderBrowsePath.split("/").slice(0, -1).join("/");
															setFolderBrowsePath(parent);
															setFolderListSearch("");
															setFolderMenuOpen(false);
														}} aria-label="Go up a folder" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10">
                  <ArrowLeft className="h-4.5 w-4.5" />
                </button> : <FolderOpen className="h-5 w-5 shrink-0 text-zinc-100" />}
                <h2 className="truncate font-display text-lg font-bold text-white">
                  {folderViewState.currentTitle}
                </h2>
              </div>
              <div className="relative flex shrink-0 items-center gap-1.5">
                <button type="button" onClick={() => setFolderMenuOpen((o) => !o)} aria-label="Folder options" title="Folder options" className="flex h-7 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-950 transition-opacity hover:opacity-90">
                  <Ellipsis className="h-4 w-4" />
                </button>
                {folderMenuOpen && <>
                  <div className="fixed inset-0 z-30" onClick={() => setFolderMenuOpen(false)} />
                  <div className="absolute right-0 top-9 z-40 w-52 rounded-xl border border-zinc-800 bg-[#141418] p-1.5 shadow-2xl">
                    <button type="button" onClick={() => {
																	setFolderMenuOpen(false);
																	if (folderViewState.scopeSongs.length > 0) onPlayTrack(folderViewState.scopeSongs[0].id, folderViewState.scopeSongs.map((s) => s.id));
																}} disabled={folderViewState.scopeSongs.length === 0} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-40">
                      <Play className="h-3.5 w-3.5" style={{ color: theme.accentLight }} />
                      <span>
                        Play all (
                        {folderViewState.scopeSongs.length}
                        )
                      </span>
                    </button>
                    <button type="button" onClick={() => {
																	setFolderMenuOpen(false);
																	if (folderViewState.scopeSongs.length > 0) onPlayTrack(folderViewState.scopeSongs[Math.floor(Math.random() * folderViewState.scopeSongs.length)].id, folderViewState.scopeSongs.map((s) => s.id));
																}} disabled={folderViewState.scopeSongs.length === 0} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-40">
                      <Shuffle className="h-3.5 w-3.5 text-zinc-300" />
                      <span>Shuffle all</span>
                    </button>
                    <button type="button" onClick={() => {
																	setFolderMenuOpen(false);
																	onScanPhoneSongs(() => {
																		var _phoneFolderScanInput2;
																		return (_phoneFolderScanInput2 = phoneFolderScanInputRef.current) === null || _phoneFolderScanInput2 === undefined ? undefined : _phoneFolderScanInput2.click();
																	});
																}} disabled={scanningPhone} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-40">
                      <RefreshCw className={`h-3.5 w-3.5 ${scanningPhone ? "animate-spin" : ""}`} style={{ color: theme.accentLight }} />
                      <span>
                        {scanningPhone ? "Scanning..." : "Scan All Phone Songs"}
                      </span>
                    </button>
                    <button type="button" onClick={() => {
																	setFolderMenuOpen(false);
																	if (folderBrowsePath) {
																		var _audiobookUploadInput3;
																		uploadTargetFolderRef.current = folderBrowsePath;
																		(_audiobookUploadInput3 = audiobookUploadInputRef.current) === null || _audiobookUploadInput3 === undefined || _audiobookUploadInput3.click();
																	} else {
																		var _uploadFolderInputRef2;
																		uploadTargetFolderRef.current = undefined;
																		(_uploadFolderInputRef2 = uploadFolderInputRef.current) === null || _uploadFolderInputRef2 === undefined || _uploadFolderInputRef2.click();
																	}
																}} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                      <Upload className="h-3.5 w-3.5 text-zinc-300" />
                      <span>
                        {folderBrowsePath ? "Upload Songs Here" : "Upload Folder"}
                      </span>
                    </button>
                    {folderBrowsePath && onTogglePinFolder && <button type="button" onClick={() => {
																	setFolderMenuOpen(false);
																	onTogglePinFolder(folderBrowsePath);
																}} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                      <Pin className="h-3.5 w-3.5" style={{ color: pinnedFolderSet.has(folderBrowsePath) ? theme.accentLight : undefined }} />
                      <span>
                        {pinnedFolderSet.has(folderBrowsePath) ? "Unpin folder" : "Pin folder to top"}
                      </span>
                    </button>}
                    {folderBrowsePath && onToggleExcludeFolder && <button type="button" onClick={() => {
																	setFolderMenuOpen(false);
																	onToggleExcludeFolder(folderBrowsePath);
																}} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                      {isFolderExcluded(folderBrowsePath) ? <Eye className="h-3.5 w-3.5 text-emerald-400" /> : <EyeOff className="h-3.5 w-3.5 text-amber-300" />}
                      <span>
                        {isFolderExcluded(folderBrowsePath) ? "Include in Songs tab" : "Exclude from Songs tab"}
                      </span>
                    </button>}
                  </div>
                </>}
              </div>
            </div>
            <p className="mt-1 truncate text-xs text-zinc-400">
              {folderBrowsePath ? `Internal Storage / ${folderBrowsePath.split("/").join(" / ")}` : "Internal Storage"}
            </p>
            <p className="mt-1.5 flex items-center gap-2 text-xs text-zinc-300">
              <span>
                {folderViewState.subfolders.length}
                {" "}
                {folderViewState.subfolders.length === 1 ? "subfolder" : "subfolders"}
                ,
                {" "}
                {folderViewState.scopeSongs.length}
                {" "}
                {folderViewState.scopeSongs.length === 1 ? "song" : "songs"}
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-zinc-300 tabular-nums">
                <Timer className="h-3.5 w-3.5 text-zinc-400" />
                <span>
                  {formatDuration(folderViewState.totalDurationSec)}
                </span>
              </span>
            </p>
          </div>
          <div className={`steady-scroll min-h-0 flex-1 overflow-y-auto ${currentEntry ? isPcLayout ? "pb-4" : "pb-3" : "pb-2"}`}>
            {folderViewState.subfolders.length === 0 && folderViewState.directSongs.length === 0 ? <p className="px-6 py-12 text-center text-sm text-zinc-500">
              {folderListSearch.trim() ? "No matching folders or songs." : "No folders found here yet."}
            </p> : <>
              {folderViewState.subfolders.length > 0 && <div className={isPcLayout ? "grid grid-cols-2 gap-2.5 px-2 py-3 xl:grid-cols-3" : "divide-y divide-zinc-900/60 py-1"}>
                {folderViewState.subfolders.map((sub) => <div key={sub.fullPath} className={`flex min-h-[54px] w-full items-center justify-between gap-2 transition-colors ${isPcLayout ? "rounded-xl border border-zinc-800/70 bg-zinc-950/60 pl-4 pr-1.5 py-2 hover:border-zinc-700 hover:bg-zinc-900/80" : "pl-5 pr-2 py-1.5 hover:bg-zinc-900/50"} ${sub.isExcluded ? "opacity-55" : ""}`}>
                  <button type="button" onClick={() => {
													setFolderBrowsePath(sub.fullPath);
													setFolderListSearch("");
													setFolderMenuOpen(false);
												}} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3.5 text-left">
                    <Folder className="h-5 w-5 shrink-0" style={sub.isPinned ? { color: theme.accentLight } : { color: "#f4f4f5" }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium text-zinc-100">
                        {sub.name}
                      </p>
                      <p className="truncate font-mono text-[11px] text-zinc-400 tabular-nums">
                        {sub.songs.length} {sub.songs.length === 1 ? "song" : "songs"}
                        {sub.durationSec > 0 ? ` · ${formatDuration(sub.durationSec)}` : ""}
                        {sub.isPinned ? " · Pinned" : ""}
                        {sub.isExcluded ? " · Excluded" : ""}
                      </p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center">
                    {onTogglePinFolder && <button type="button" onClick={() => onTogglePinFolder(sub.fullPath)} aria-label={sub.isPinned ? `Unpin ${sub.name}` : `Pin ${sub.name}`} title={sub.isPinned ? "Unpin folder" : "Pin folder to top"} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white">
                      <Pin className="h-4 w-4" style={sub.isPinned ? { color: theme.accentLight } : undefined} />
                    </button>}
                    {onToggleExcludeFolder && <button type="button" onClick={() => onToggleExcludeFolder(sub.fullPath)} aria-label={sub.isExcluded ? `Include ${sub.name} in Songs` : `Exclude ${sub.name} from Songs`} title={sub.isExcluded ? "Include in Songs tab" : "Exclude from Songs tab"} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white">
                      {sub.isExcluded ? <Eye className="h-4 w-4 text-emerald-400" /> : <EyeOff className="h-4 w-4" />}
                    </button>}
                  </div>
                </div>)}
              </div>}
              {folderViewState.directSongs.length > 0 && <div className="divide-y divide-zinc-900/80 border-t border-zinc-900/70">
                {folderViewState.directSongs.map((entry) => renderSongRow(entry, folderViewState.directSongs.map((s) => s.id)))}
              </div>}
            </>}
          </div>
          <div className={`shrink-0 border-t border-zinc-800/80 px-4 pt-2 ${currentEntry || smartPick.pickMode ? isPcLayout ? "pb-24" : "pb-20" : "pb-2.5"} ${wallpaperActive ? "bg-black/75" : "bg-[#0b0b0e]/95"}`}>
            <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/90 px-3">
              <Search className="h-4 w-4 shrink-0 text-zinc-400" />
              <input type="text" value={folderListSearch} onChange={(e) => setFolderListSearch(e.target.value)} placeholder="Search in this list..." className="min-h-[40px] w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
              {folderListSearch && <button type="button" onClick={() => setFolderListSearch("")} aria-label="Clear folder search" className="text-zinc-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>}
            </div>
          </div>
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 6) <= 1 && <div className={isPcLayout ? "mx-auto grid max-w-6xl xl:max-w-7xl grid-cols-2 gap-3 p-6 xl:grid-cols-3" : "mx-auto max-w-3xl divide-y divide-zinc-900/80"}>
          {artistsList.map(([artist, list]) => {
									const thumb = !ignoreTrackArt ? list.map((e) => getMeta(e).coverUrl).find(Boolean) : undefined;
									return <button key={artist} type="button" onClick={() => {
											setSubTab("artists");
											setSelectedArtist(artist);
										}} className={`flex min-h-[64px] w-full items-center justify-between gap-3 text-left transition-colors ${isPcLayout ? "rounded-2xl border border-zinc-800/80 bg-zinc-950/60 px-4 py-3 hover:border-zinc-700 hover:bg-zinc-900/80" : "px-5 py-2.5 hover:bg-zinc-900/60"}`}>
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-zinc-400">
                {thumb ? <img src={thumb} alt={artist} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <User className="h-5 w-5" />}
              </div>
              <p className="truncate text-[15px] font-medium text-zinc-100">
                {artist}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono text-xs text-zinc-400 tabular-nums">
                {list.length}
                {" "}
                {list.length === 1 ? "song" : "songs"}
              </span>
              <ChevronRight className="h-4 w-4 text-zinc-500" />
            </div>
          </button>;
								})}
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 7) <= 1 && <div className={isPcLayout ? "mx-auto grid max-w-6xl xl:max-w-7xl grid-cols-2 gap-3 p-6 xl:grid-cols-3" : "mx-auto max-w-3xl divide-y divide-zinc-900/80"}>
          {albumsList.map(([album, list]) => {
									const thumb = !ignoreTrackArt ? list.map((e) => getMeta(e).coverUrl).find(Boolean) : undefined;
									return <button key={album} type="button" onClick={() => {
											setSubTab("albums");
											setSelectedAlbum(album);
										}} className={`flex min-h-[64px] w-full items-center justify-between gap-3 text-left transition-colors ${isPcLayout ? "rounded-2xl border border-zinc-800/80 bg-zinc-950/60 px-4 py-3 hover:border-zinc-700 hover:bg-zinc-900/80" : "px-5 py-2.5 hover:bg-zinc-900/60"}`}>
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-zinc-400">
                {thumb ? <img src={thumb} alt={album} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Disc3 className="h-5 w-5" />}
              </div>
              <p className="truncate text-[15px] font-medium text-zinc-100">
                {album}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono text-xs text-zinc-400 tabular-nums">
                {list.length}
                {" "}
                {list.length === 1 ? "song" : "songs"}
              </span>
              <ChevronRight className="h-4 w-4 text-zinc-500" />
            </div>
          </button>;
								})}
        </div>}
      </div>
      <div className={`steady-scroll h-full w-full shrink-0 overflow-y-auto ${currentEntry ? isPcLayout ? "pb-28" : "pb-24" : "pb-6"}`}>
        {Math.abs(activePagerIndex - 8) <= 1 && <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl px-4" : "mx-auto max-w-3xl"}>
          <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-3.5">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Playing Queue</h2>
              <p className="font-mono text-xs text-zinc-400">
                {queueIds.length}
                {" tracks"}
              </p>
            </div>
            {queueIds.length > 0 && <button type="button" onClick={onClearQueue} className="min-h-[40px] rounded-lg px-3 text-xs font-medium text-zinc-400 hover:bg-zinc-900 hover:text-red-400">Clear Queue</button>}
          </div>
          {queueIds.length === 0 ? <p className="px-6 py-12 text-center text-sm text-zinc-500">Queue is empty. Tap any song to start playing.</p> : <div className="divide-y divide-zinc-900">
            {queueIds.map((id, idx) => {
										const entry = entryMap[id];
										if (!entry) return null;
										const meta = getMeta(entry);
										const isCurrent = id === currentTrackId;
										return <div key={`${id}-${idx}`} className="flex min-h-[60px] items-center gap-3 px-4 py-2" style={isCurrent ? { backgroundColor: theme.accentRowBg } : undefined}>
              <button type="button" onClick={() => onPlayTrack(id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900">
                  {!ignoreTrackArt && meta.coverUrl ? <img src={meta.coverUrl} alt={meta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-600" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm font-medium ${isCurrent ? "" : "text-zinc-100"}`} style={isCurrent ? { color: theme.accentLight } : undefined}>
                    {meta.title}
                  </p>
                  <p className="truncate text-xs text-zinc-400">
                    {meta.artist}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-0.5">
                <button type="button" disabled={idx === 0} onClick={() => onMoveQueueItem(idx, idx - 1)} aria-label="Move up" className="flex h-10 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-25">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" disabled={idx === queueIds.length - 1} onClick={() => onMoveQueueItem(idx, idx + 1)} aria-label="Move down" className="flex h-10 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-25">
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => onRemoveFromQueue(idx)} aria-label="Remove from queue" className="flex h-10 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-red-400">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>;
									})}
          </div>}
        </div>}
      </div>
    </div>
  </div>}
  {smartPick.pickMode && !playerSheetOpen && <div className={`pointer-events-none fixed inset-x-0 z-30 ${isPcLayout ? "bottom-5 left-60 px-6" : "bottom-16 px-3"}`}>
    <div className={`pointer-events-auto mx-auto flex items-center justify-between gap-1.5 rounded-2xl border bg-zinc-950/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md ${isPcLayout ? "max-w-5xl" : "max-w-3xl"}`} style={{ borderColor: theme.accentBorder }}>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="flex h-8 min-w-[32px] items-center justify-center rounded-xl px-2 font-mono text-xs font-bold tabular-nums whitespace-nowrap" style={{
								backgroundColor: theme.accent,
								color: theme.accentContrastText
							}}>
          {activePickedCount}
        </span>
        <button type="button" onClick={() => allVisiblePicked ? smartPick.deselectAll() : smartPick.selectAllVisible()} disabled={activePickScopeIds.length === 0} className="min-h-[38px] rounded-xl px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-40 whitespace-nowrap">
          {allVisiblePicked ? "None" : "All"}
        </button>
      </div>
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        {!isVideoScope && <>
          <button type="button" disabled={pickedAudioEntries.length === 0} onClick={() => {
										const ids = pickedAudioEntries.map((e) => e.id);
										if (ids.length === 0) return;
										onPlayTrack(ids[0], ids);
										smartPick.exitPickMode();
									}} className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-35 whitespace-nowrap" style={{
										backgroundColor: theme.accentSoftBg,
										color: theme.accentLight
									}}>
            <Play className="h-3.5 w-3.5" />
            <span>Play</span>
          </button>
          <button type="button" disabled={pickedAudioEntries.length === 0} onClick={() => {
										const ids = pickedAudioEntries.map((e) => e.id);
										if (ids.length === 0) return;
										if (onAddTracksToQueue) onAddTracksToQueue(ids);
										else for (const id of ids) onAddToQueue(id, false);
										smartPick.exitPickMode();
									}} className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/10 disabled:opacity-35 whitespace-nowrap">
            <ListMusic className="h-3.5 w-3.5" />
            <span>Queue</span>
          </button>
          <button type="button" disabled={pickedAudioEntries.length === 0} onClick={() => {
										const ids = pickedAudioEntries.map((e) => e.id);
										if (ids.length === 0) return;
										setPlaylistPickerTrackIds(ids);
									}} className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/10 disabled:opacity-35 whitespace-nowrap">
            <Plus className="h-3.5 w-3.5" />
            <span>Playlist</span>
          </button>
          {onSetTracksAudiobook && <button type="button" disabled={pickedAudioEntries.length === 0} onClick={() => {
										const ids = pickedAudioEntries.map((e) => e.id);
										if (ids.length === 0) return;
										onSetTracksAudiobook(ids, subTab !== "audiobooks");
										smartPick.exitPickMode();
									}} className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-orange-200 hover:bg-white/10 disabled:opacity-35 whitespace-nowrap">
            <BookOpen className="h-3.5 w-3.5" />
            <span>
              {subTab === "audiobooks" ? "To Songs" : "Audiobook"}
            </span>
          </button>}
        </>}
        <button type="button" disabled={activePickedCount === 0} onClick={() => void handleDeletePickedBatch()} aria-label="Delete picked items" className="flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-red-400 hover:bg-red-950/50 disabled:opacity-35 whitespace-nowrap">
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete</span>
        </button>
        <button type="button" onClick={smartPick.exitPickMode} aria-label="Exit smart pick" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  </div>}
  {currentEntry && currentMeta && !smartPick.pickMode && (isPcLayout ? <div ref={miniBarRef} className={`fixed bottom-0 left-60 right-0 z-30 grid h-20 grid-cols-12 items-center gap-4 border-t px-6 backdrop-blur-xl transition-colors duration-300 ${playerSheetOpen ? "pointer-events-none opacity-0" : ""}`} style={{
					backgroundColor: effectivePalette.miniBg,
					borderColor: wallpaperActive ? theme.accentBorder : effectivePalette.subtleBorder,
					color: effectivePalette.text
				}}>
    <div className="col-span-4 flex min-w-0 items-center gap-3">
      <button type="button" onClick={() => {
									setShowArtControls(true);
									setPlayerSheetOpen(true);
								}} className="flex min-w-0 flex-1 items-center gap-3 text-left hover:opacity-90 focus:outline-none">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border" style={{
										borderColor: effectivePalette.subtleBorder,
										backgroundColor: effectivePalette.bgSecondary
									}}>
          {!ignoreTrackArt && currentMeta.coverUrl ? <img src={currentMeta.coverUrl} alt={currentMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-5 w-5 opacity-70" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" style={{ color: effectivePalette.text }}>
            {currentMeta.title}
          </p>
          {currentLiveLyricLine ? <p className="truncate text-xs font-medium" style={{ color: theme.accentLight }}>
            ♪ {currentLiveLyricLine}
          </p> : <p className="truncate text-xs" style={{ color: effectivePalette.mutedText }}>
            {currentMeta.artist}
          </p>}
        </div>
      </button>
      <button type="button" onClick={() => onToggleFavorite(currentEntry.id)} aria-label={currentMeta.isFavorite ? "Remove favorite" : "Favorite"} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10">
        <Heart className={`h-4 w-4 ${currentMeta.isFavorite ? "fill-rose-500 text-rose-500" : ""}`} style={currentMeta.isFavorite ? undefined : { color: effectivePalette.mutedText }} />
      </button>
      <button type="button" onClick={() => onOpenArtworkEditor(currentEntry)} aria-label="Edit artwork and tags" title="Artwork, Tags & Lyrics" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: effectivePalette.mutedText }}>
        <Tag className="h-4 w-4" />
      </button>
    </div>
    <div className="col-span-5 flex flex-col items-center justify-center gap-1">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onToggleShuffle} aria-label={`Shuffle ${shuffle ? "On" : "Off"}`} className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: shuffle ? theme.accentLight : effectivePalette.mutedText }}>
          <Shuffle className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={onPrevTrack} aria-label="Previous track" className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: effectivePalette.text }}>
          <SkipBack className="h-4 w-4 fill-current" />
        </button>
        <button type="button" onClick={onTogglePlayPause} aria-label={isPlaying ? "Pause" : "Play"} className="flex h-9 w-9 items-center justify-center rounded-full shadow-md transition-transform active:scale-95" style={{
										backgroundColor: theme.accent,
										color: theme.accentContrastText
									}}>
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>
        <button type="button" onClick={onNextTrack} aria-label="Next track" className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: effectivePalette.text }}>
          <SkipForward className="h-4 w-4 fill-current" />
        </button>
        <button type="button" onClick={onCycleRepeat} aria-label={`Repeat: ${repeatMode}`} className="relative flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: repeatMode !== "off" ? theme.accentLight : effectivePalette.mutedText }}>
          <Repeat className="h-3.5 w-3.5" />
          {repeatMode === "one" && <span className="absolute right-1 top-1 font-mono text-[8px] font-bold">1</span>}
        </button>
      </div>
      <div className="flex w-full max-w-lg items-center gap-2.5">
        <span className="w-10 text-right font-mono text-[11px] tabular-nums" style={{ color: effectivePalette.mutedText }}>
          {formatDuration(currentTime)}
        </span>
        <div className="flex-1">
          <SteadyScrubber value={currentTime} max={currentEffectiveDuration > 0 ? currentEffectiveDuration : 1} onChange={onSeek} accentColor={wallpaperActive ? theme.accentLight : effectivePalette.trackFill} trackClassName="bg-transparent" trackStyle={{ backgroundColor: effectivePalette.trackBg }} thumbBorderColor={wallpaperActive ? theme.accentLight : effectivePalette.trackFill} ariaLabel="Seek audio position" />
        </div>
        <span className="w-10 font-mono text-[11px] tabular-nums" style={{ color: effectivePalette.mutedText }}>
          {formatDuration(currentEffectiveDuration)}
        </span>
      </div>
    </div>
    <div className="col-span-3 flex items-center justify-end gap-1.5">
      <button type="button" onClick={() => {
									setPcStudioTab("lyrics");
									setPlayerSheetOpen(true);
								}} aria-label="Open studio lyrics" title="Lyrics" className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: ((_currentMeta$lyrics = currentMeta.lyrics) === null || _currentMeta$lyrics === undefined ? undefined : _currentMeta$lyrics.trim()) ? theme.accentLight : effectivePalette.mutedText }}>
        <FileText className="h-4 w-4" />
      </button>
      <button type="button" onClick={() => {
									setPcStudioTab("queue");
									setPlayerSheetOpen(true);
								}} aria-label="Open playing queue" title="Playing Queue" className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: effectivePalette.mutedText }}>
        <ListMusic className="h-4 w-4" />
      </button>
      <div className="hidden items-center gap-1.5 sm:flex px-1">
        <Volume2 className="h-4 w-4 shrink-0" style={{ color: effectivePalette.mutedText }} />
        <input type="range" min={0} max={1} step={.01} value={volume} onChange={(e) => onChangeVolume(Number(e.target.value))} aria-label="Playback volume" className="w-20 accent-amber-400" />
      </div>
      <button type="button" onClick={() => {
									setShowArtControls(true);
									setPlayerSheetOpen(true);
								}} aria-label="Expand Now Playing Studio" title="Expand Player" className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: effectivePalette.text }}>
        <Maximize2 className="h-4 w-4" />
      </button>
    </div>
  </div> : <div ref={miniBarRef} onTouchStart={handleMiniTouchStart} onTouchMove={handleMiniTouchMove} onTouchEnd={handleMiniTouchEnd} onTouchCancel={handleMiniTouchEnd} onPointerDown={handleMiniPointerDown} onPointerMove={handleMiniPointerMove} onPointerUp={handleMiniPointerUp} onPointerCancel={handleMiniPointerUp} className={`pointer-events-none fixed inset-x-0 bottom-16 z-30 px-3 will-change-transform ${playerSheetOpen ? "invisible" : ""}`} style={{
					transform: "translate3d(0, 0px, 0)",
					opacity: playerSheetOpen ? 0 : 1,
					transition: "opacity 200ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1)"
				}}>
    <div className="pointer-events-auto mx-auto flex max-w-3xl items-center justify-between gap-2 rounded-2xl border px-3 py-2 shadow-2xl transition-colors duration-300" style={{
						backgroundColor: effectivePalette.miniBg,
						borderColor: wallpaperActive ? theme.accentBorder : effectivePalette.subtleBorder,
						color: effectivePalette.text
					}}>
      <button type="button" onClick={() => {
							setShowArtControls(true);
							setPlayerSheetOpen(true);
						}} className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border" style={{
								borderColor: effectivePalette.subtleBorder,
								backgroundColor: effectivePalette.bgSecondary
							}}>
          {!ignoreTrackArt && currentMeta.coverUrl ? <img src={currentMeta.coverUrl} alt={currentMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-5 w-5 opacity-70" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" style={{ color: effectivePalette.text }}>
            {currentMeta.title}
          </p>
          {currentLiveLyricLine ? <p className="truncate text-xs font-medium" style={{ color: theme.accentLight }}>
            ♪ {currentLiveLyricLine}
          </p> : <p className="truncate text-xs" style={{ color: effectivePalette.mutedText }}>
            {currentMeta.artist}
          </p>}
        </div>
      </button>
      <div data-mini-no-drag="true" className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={() => {
							setShowArtControls(true);
							setShowPlayerLiveLyrics(true);
							setPlayerSheetOpen(true);
						}} aria-label="Open live lyrics" title="Live Lyrics" className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: hasCurrentTrackLyrics ? theme.accentLight : effectivePalette.mutedText }}>
          <AlignCenter className="h-4.5 w-4.5" />
        </button>
        <button type="button" onClick={onCycleRepeat} aria-label={`Repeat: ${repeatMode}`} className="relative flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10" style={{ color: repeatMode !== "off" ? theme.accentLight : effectivePalette.mutedText }}>
          <Repeat className="h-4.5 w-4.5" />
          {repeatMode === "one" && <span className="absolute right-1.5 top-1.5 font-mono text-[9px] font-bold">1</span>}
        </button>
        <button type="button" onClick={onTogglePlayPause} aria-label={isPlaying ? "Pause" : "Play"} className="flex h-11 w-11 items-center justify-center rounded-full shadow-md transition-transform active:scale-95" style={{
								backgroundColor: theme.accent,
								color: theme.accentContrastText
							}}>
          {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
        </button>
      </div>
    </div>
  </div>)}
  {currentEntry && currentMeta && <div ref={sheetOverlayRef} role="dialog" aria-modal={playerSheetOpen} aria-hidden={!playerSheetOpen} aria-label="Now Playing" className={isPcLayout ? "fixed inset-0 z-40 flex items-center justify-center p-6" : "fixed inset-0 z-40 flex flex-col justify-end"} style={{
					visibility: playerSheetOpen ? "visible" : "hidden",
					pointerEvents: playerSheetOpen ? "auto" : "none"
				}}>
    <div ref={sheetBackdropRef} aria-hidden="true" onClick={() => {
						if (!playerTouchLocked) setPlayerSheetOpen(false);
					}} className="absolute inset-0 bg-black" style={{
						opacity: 0,
						transition: "opacity 240ms ease"
					}} />
    <div ref={sheetPanelRef} onTouchStart={handleSheetTouchStart} onTouchMove={handleSheetTouchMove} onTouchEnd={handleSheetTouchEnd} onTouchCancel={handleSheetTouchEnd} onPointerDown={handleSheetPointerDown} onPointerMove={handleSheetPointerMove} onPointerUp={handleSheetPointerUp} onPointerCancel={handleSheetPointerUp} className={isPcLayout ? "relative flex h-[min(86dvh,760px)] w-[min(94vw,1160px)] flex-col overflow-hidden rounded-3xl border shadow-2xl will-change-transform" : fullBleedArt ? "relative flex h-[100dvh] w-full flex-col overflow-hidden bg-black shadow-2xl will-change-transform sm:mx-auto sm:my-4 sm:h-[93dvh] sm:max-w-lg sm:rounded-3xl" : "relative flex h-[97dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-black shadow-2xl will-change-transform sm:mx-auto sm:mb-4 sm:h-[93dvh] sm:max-w-lg sm:rounded-3xl"} style={{
						backgroundColor: isPcLayout ? effectivePalette.bg : fullBleedArt ? "#050507" : effectivePalette.bg,
						borderColor: isPcLayout ? effectivePalette.subtleBorder : undefined,
						color: effectivePalette.text,
						transform: isPcLayout ? "translate3d(0, 14px, 0) scale(0.97)" : "translate3d(0, 100%, 0)",
						opacity: isPcLayout ? 0 : 1,
						transition: "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease, background-color 450ms ease"
					}}>
      {isPcLayout ? <>
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-6" style={{ borderColor: effectivePalette.subtleBorder }}>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setPlayerSheetOpen(false)} aria-label="Collapse now playing studio" className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-black/15">
              <ChevronDown className="h-5 w-5" />
            </button>
            <span className="font-mono text-[11px] font-semibold uppercase tracking-widest" style={{ color: effectivePalette.mutedText }}>
              {isCurrentAudiobook ? `Audiobook · ${audiobookSpeed}×` : "Now Playing Studio"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setShowSleepTimerModal(true)} aria-label="Sleep timer" className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors hover:bg-black/15" style={{ color: sleepTimerRemainingSec !== null ? theme.accentLight : effectivePalette.mutedText }}>
              <Timer className="h-4 w-4" />
              {sleepTimerRemainingSec !== null ? <span className="font-mono text-[11px] font-semibold tabular-nums">
                {formatCountdown(sleepTimerRemainingSec)}
              </span> : <span>Timer</span>}
            </button>
            <button type="button" onClick={() => onOpenArtworkEditor(currentEntry)} aria-label="Edit artwork and tags" className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors hover:bg-black/15" style={{ color: effectivePalette.mutedText }}>
              <Tag className="h-4 w-4" />
              <span>Art & Tags</span>
            </button>
            <button type="button" onClick={() => setShowPlayerSettings(true)} aria-label="Player settings" className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-black/15" style={{ color: effectivePalette.mutedText }}>
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setPlayerSheetOpen(false)} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-black/15" style={{ color: effectivePalette.mutedText }}>
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-12 overflow-hidden">
          <div className="steady-scroll col-span-7 flex flex-col justify-between overflow-y-auto border-r p-7" style={{ borderColor: effectivePalette.subtleBorder }}>
            <div className="flex flex-1 items-center justify-center py-2">
              <div className="aspect-square w-full max-w-[300px] xl:max-w-[340px] overflow-hidden rounded-2xl shadow-2xl" style={{
										backgroundColor: effectivePalette.bgSecondary,
										border: `1px solid ${effectivePalette.subtleBorder}`
									}}>
                {!ignoreTrackArt && currentMeta.coverUrl ? <img src={currentMeta.coverUrl} alt={currentMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <div className="flex h-full w-full flex-col items-center justify-center">
                  <Music className="h-20 w-20 opacity-40" />
                  {ignoreTrackArt && <span className="mt-2 font-mono text-[11px]" style={{ color: effectivePalette.mutedText }}>Art hidden by settings</span>}
                </div>}
              </div>
            </div>
            <div className="mx-auto w-full max-w-xl space-y-4 pt-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-2xl font-bold leading-snug" style={{ color: effectivePalette.text }}>
                    {currentMeta.title}
                  </h2>
                  <p className="mt-0.5 truncate text-sm font-medium" style={{ color: effectivePalette.mutedText }}>
                    {[
													currentMeta.artist !== "<unknown>" ? currentMeta.artist : "Unknown Artist",
													currentMeta.album,
													currentMeta.year ? String(currentMeta.year) : ""
												].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => onToggleFavorite(currentEntry.id)} aria-label={currentMeta.isFavorite ? "Remove from favorites" : "Add to favorites"} className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/15">
                    <Heart className={`h-5 w-5 ${currentMeta.isFavorite ? "fill-rose-500 text-rose-500" : ""}`} style={currentMeta.isFavorite ? undefined : { color: effectivePalette.mutedText }} />
                  </button>
                  <button type="button" onClick={() => setActionTrack(currentEntry)} aria-label={`More options for ${currentMeta.title}`} className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/15" style={{ color: effectivePalette.mutedText }}>
                    <EllipsisVertical className="h-5 w-5" />
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                <SteadyScrubber value={currentTime} max={currentEffectiveDuration > 0 ? currentEffectiveDuration : 1} onChange={onSeek} accentColor={wallpaperActive ? theme.accentLight : effectivePalette.trackFill} trackClassName="bg-transparent" trackStyle={{ backgroundColor: effectivePalette.trackBg }} thumbBorderColor={wallpaperActive ? theme.accentLight : effectivePalette.trackFill} ariaLabel="Seek audio position" />
                <div className="flex items-center justify-between font-mono text-xs font-medium tabular-nums" style={{ color: effectivePalette.mutedText }}>
                  <span>
                    {formatDuration(currentTime)}
                  </span>
                  <span>
                    {formatDuration(currentEffectiveDuration)}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 pt-1">
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={onToggleShuffle} aria-label={`Shuffle ${shuffle ? "On" : "Off"}`} className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/15" style={{ color: shuffle ? theme.accentLight : effectivePalette.mutedText }}>
                    <Shuffle className="h-4.5 w-4.5" />
                  </button>
                  {isCurrentAudiobook && <button type="button" onClick={() => onSeek(Math.max(0, currentTime - 15))} aria-label="Rewind 15 seconds" className="flex h-9 items-center gap-1 rounded-lg px-2 font-mono text-[11px] font-semibold hover:bg-black/15" style={{ color: effectivePalette.text }}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>15s</span>
                  </button>}
                  <button type="button" onClick={onPrevTrack} aria-label="Previous track" className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90 hover:bg-black/15" style={{ color: effectivePalette.text }}>
                    <SkipBack className="h-6 w-6 fill-current" />
                  </button>
                  <button type="button" onClick={onTogglePlayPause} aria-label={isPlaying ? "Pause" : "Play"} className="flex h-14 w-14 items-center justify-center rounded-2xl shadow-xl transition-transform active:scale-95" style={{
														backgroundColor: wallpaperActive ? theme.accent : effectivePalette.pillBg,
														border: `2px solid ${wallpaperActive ? theme.accentBorder : effectivePalette.subtleBorder}`,
														color: wallpaperActive ? theme.accentContrastText : effectivePalette.text
													}}>
                    {isPlaying ? <Pause className="h-7 w-7 fill-current" /> : <Play className="ml-0.5 h-7 w-7 fill-current" />}
                  </button>
                  <button type="button" onClick={onNextTrack} aria-label="Next track" className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90 hover:bg-black/15" style={{ color: effectivePalette.text }}>
                    <SkipForward className="h-6 w-6 fill-current" />
                  </button>
                  {isCurrentAudiobook && <button type="button" onClick={() => onSeek(Math.min(currentEffectiveDuration || currentTime + 30, currentTime + 30))} aria-label="Forward 30 seconds" className="flex h-9 items-center gap-1 rounded-lg px-2 font-mono text-[11px] font-semibold hover:bg-black/15" style={{ color: effectivePalette.text }}>
                    <span>30s</span>
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>}
                  <button type="button" onClick={onCycleRepeat} aria-label={`Repeat: ${repeatMode}`} className="relative flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/15" style={{ color: repeatMode !== "off" ? theme.accentLight : effectivePalette.mutedText }}>
                    <Repeat className="h-4.5 w-4.5" />
                    {repeatMode === "one" && <span className="absolute right-1.5 top-1.5 font-mono text-[9px] font-bold" style={{ color: theme.accentLight }}>1</span>}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  {isCurrentAudiobook && <>
                    <button type="button" onClick={cycleAudiobookSpeed} aria-label="Change audiobook speed" className="flex h-8 items-center rounded-lg px-2 font-mono text-[11px] font-bold" style={{
														backgroundColor: theme.accent,
														color: theme.accentContrastText
													}}>
                      {audiobookSpeed}
                      ×
                    </button>
                    <button type="button" onClick={() => onAddAudiobookBookmark(currentEntry.id, currentTime)} aria-label="Bookmark timestamp" title="Bookmark current position" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/15" style={{ color: theme.accentLight }}>
                      <BookmarkPlus className="h-4.5 w-4.5" />
                    </button>
                  </>}
                  <Volume2 className="h-4 w-4 shrink-0" style={{ color: effectivePalette.mutedText }} />
                  <input type="range" min={0} max={1} step={.01} value={volume} onChange={(e) => onChangeVolume(Number(e.target.value))} aria-label="Playback volume" className="w-24 accent-amber-400" />
                </div>
              </div>
            </div>
          </div>
          <div className="col-span-5 flex min-h-0 flex-col bg-black/20">
            <div className="flex shrink-0 items-center justify-between border-b px-5" style={{ borderColor: effectivePalette.subtleBorder }}>
              <div className="flex items-center gap-5">
                <button type="button" onClick={() => setPcStudioTab("lyrics")} className={`border-b-2 py-3.5 text-sm font-semibold transition-colors ${pcStudioTab === "lyrics" ? "" : "border-transparent opacity-65 hover:opacity-100"}`} style={pcStudioTab === "lyrics" ? {
											borderColor: theme.accentLight,
											color: effectivePalette.text
										} : { color: effectivePalette.mutedText }}>Lyrics</button>
                <button type="button" onClick={() => setPcStudioTab("queue")} className={`border-b-2 py-3.5 text-sm font-semibold tabular-nums transition-colors ${pcStudioTab === "queue" ? "" : "border-transparent opacity-65 hover:opacity-100"}`} style={pcStudioTab === "queue" ? {
											borderColor: theme.accentLight,
											color: effectivePalette.text
										} : { color: effectivePalette.mutedText }}>
                  Queue (
                  {queueIds.length}
                  )
                </button>
              </div>
              {pcStudioTab === "lyrics" ? <div className="flex items-center gap-1.5">
                <input ref={pcStudioLyricsFileRef} type="file" accept=".lrc,.txt,text/plain" className="hidden" onChange={async (e) => {
												var _e$target$files;
												const f = (_e$target$files = e.target.files) === null || _e$target$files === undefined ? undefined : _e$target$files[0];
												e.target.value = "";
												if (!f) return;
												try {
													const txt = (await f.text()).replace(/^\uFEFF/, "").trim();
													setPcStudioLyricsDraft(txt);
													setPcStudioInlineLyricsEdit(true);
													setPcStudioLyricsMsg(`Loaded ${f.name}. Click Save to write to song.`);
												} catch {
													setPcStudioLyricsMsg("Could not read lyrics file.");
												}
											}} />
                <button type="button" onClick={() => {
												var _pcStudioLyricsFileRe;
												return (_pcStudioLyricsFileRe = pcStudioLyricsFileRef.current) === null || _pcStudioLyricsFileRe === undefined ? undefined : _pcStudioLyricsFileRe.click();
											}} className="flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium hover:bg-white/10" style={{ borderColor: effectivePalette.subtleBorder }} title="Import .lrc or .txt">
                  <Upload className="h-3 w-3" />
                  <span>.lrc</span>
                </button>
                <button type="button" onClick={() => {
												setPcStudioLyricsMsg(null);
												setPcStudioInlineLyricsEdit((v) => !v);
											}} className="flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold" style={{
												backgroundColor: pcStudioInlineLyricsEdit ? effectivePalette.pillBg : theme.accent,
												color: pcStudioInlineLyricsEdit ? effectivePalette.text : theme.accentContrastText
											}}>
                  <PenLine className="h-3 w-3" />
                  <span>
                    {pcStudioInlineLyricsEdit ? "View" : "Edit"}
                  </span>
                </button>
              </div> : queueIds.length > 0 ? <button type="button" onClick={onClearQueue} className="rounded-lg px-2.5 py-1 text-xs font-medium opacity-75 hover:bg-black/15 hover:text-red-400 hover:opacity-100">Clear</button> : null}
            </div>
            <div className={`min-h-0 flex-1 p-5 ${pcStudioTab === "lyrics" && !pcStudioInlineLyricsEdit && parsedPcStudioLyrics.lines.length > 0 ? "flex flex-col overflow-hidden" : "steady-scroll overflow-y-auto"}`}>
              {pcStudioTab === "lyrics" ? pcStudioInlineLyricsEdit ? <div className="flex h-full flex-col gap-3">
                <textarea value={pcStudioLyricsDraft} onChange={(e) => setPcStudioLyricsDraft(e.target.value)} rows={14} className="steady-scroll w-full flex-1 resize-none rounded-xl border bg-black/35 p-3.5 text-sm leading-relaxed focus:outline-none" style={{
												borderColor: effectivePalette.subtleBorder,
												color: effectivePalette.text
											}} placeholder={"Type or paste plain lyrics or synced .lrc lines...\n\n[00:12.40] First line\n[00:18.00] Second line"} />
                {pcStudioLyricsMsg && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  {pcStudioLyricsMsg}
                </p>}
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setPcStudioLyricsDraft("")} disabled={!pcStudioLyricsDraft.trim() || pcStudioLyricsSaving} className="flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium opacity-80 hover:border-red-500/40 hover:text-red-300 disabled:opacity-35" style={{ borderColor: effectivePalette.subtleBorder }}>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </button>
                  <button type="button" disabled={pcStudioLyricsSaving || !onSaveTrackLyrics} onClick={async () => {
													if (!onSaveTrackLyrics || !currentEntry) return;
													setPcStudioLyricsSaving(true);
													setPcStudioLyricsMsg(null);
													try {
														const res = await onSaveTrackLyrics(currentEntry.id, pcStudioLyricsDraft.trim());
														setPcStudioInlineLyricsEdit(false);
														setPcStudioLyricsMsg((res === null || res === undefined ? undefined : res.wroteToStorage) ? "Saved lyrics to file storage (song date preserved)." : "Saved lyrics in library (song date preserved).");
													} finally {
														setPcStudioLyricsSaving(false);
													}
												}} className="flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-45" style={{
													backgroundColor: theme.accent,
													color: theme.accentContrastText
												}}>
                    <Check className="h-4 w-4" />
                    <span>
                      {pcStudioLyricsSaving ? "Saving..." : "Save Lyrics"}
                    </span>
                  </button>
                </div>
              </div> : parsedPcStudioLyrics.lines.length === 0 ? <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <FileText className="mb-3 h-10 w-10 opacity-40" />
                <p className="text-sm font-semibold">No lyrics yet for this track</p>
                <p className="mt-1 max-w-xs text-xs" style={{ color: effectivePalette.mutedText }}>Add plain lyrics or import a synced .lrc file — click any line to seek.</p>
                <div className="mt-5 flex items-center gap-2">
                  <button type="button" onClick={() => setPcStudioInlineLyricsEdit(true)} className="flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold" style={{
													backgroundColor: theme.accent,
													color: theme.accentContrastText
												}}>
                    <PenLine className="h-3.5 w-3.5" />
                    <span>Add Lyrics</span>
                  </button>
                  <button type="button" onClick={() => {
													var _pcStudioLyricsFileRe2;
													return (_pcStudioLyricsFileRe2 = pcStudioLyricsFileRef.current) === null || _pcStudioLyricsFileRe2 === undefined ? undefined : _pcStudioLyricsFileRe2.click();
												}} className="flex min-h-[38px] items-center gap-1.5 rounded-xl border px-4 text-xs font-medium hover:bg-white/10" style={{ borderColor: effectivePalette.subtleBorder }}>
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import .lrc / .txt</span>
                  </button>
                </div>
              </div> : <LiveLyricsView rawLyrics={activePcLyricsSource} trackId={currentTrackId} currentTime={currentTime} duration={currentEffectiveDuration} isPlaying={isPlaying} isViewingPlayingTrack={true} playbackRate={isCurrentAudiobook ? audiobookSpeed : audioSettings.playbackSpeed} accentLight={theme.accentLight} accentColor={theme.accent} accentContrastText={theme.accentContrastText} textColor={effectivePalette.text} mutedTextColor={effectivePalette.mutedText} subtleBorderColor={effectivePalette.subtleBorder} pillBgColor={effectivePalette.pillBg} variant="panel" statusMessage={pcStudioLyricsMsg} onSeek={onSeek} /> : queueIds.length === 0 ? <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <ListMusic className="mb-3 h-10 w-10 opacity-40" />
                <p className="text-sm font-medium opacity-75">Queue is empty</p>
              </div> : <div className="divide-y divide-white/10">
                {queueIds.map((id, idx) => {
										const entry = entryMap[id];
										if (!entry) return null;
										const meta = getMeta(entry);
										const isCurrent = id === currentTrackId;
										return <div key={`pc-q-${id}-${idx}`} className="flex min-h-[54px] items-center gap-2.5 rounded-xl px-2 py-1.5" style={isCurrent ? { backgroundColor: theme.accentRowBg } : undefined}>
                  <button type="button" onClick={() => onPlayTrack(id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900">
                      {!ignoreTrackArt && meta.coverUrl ? <img src={meta.coverUrl} alt={meta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" style={isCurrent ? { color: theme.accentLight } : undefined}>
                        {meta.title}
                      </p>
                      <p className="truncate text-xs" style={{ color: effectivePalette.mutedText }}>
                        {meta.artist}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-0.5">
                    <button type="button" disabled={idx === 0} onClick={() => onMoveQueueItem(idx, idx - 1)} aria-label="Move up" className="flex h-8 w-8 items-center justify-center rounded-lg opacity-70 hover:bg-white/10 hover:opacity-100 disabled:opacity-25">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" disabled={idx === queueIds.length - 1} onClick={() => onMoveQueueItem(idx, idx + 1)} aria-label="Move down" className="flex h-8 w-8 items-center justify-center rounded-lg opacity-70 hover:bg-white/10 hover:opacity-100 disabled:opacity-25">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => onRemoveFromQueue(idx)} aria-label="Remove from queue" className="flex h-8 w-8 items-center justify-center rounded-lg opacity-70 hover:bg-white/10 hover:text-red-400 hover:opacity-100">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>;
									})}
              </div>}
            </div>
          </div>
        </div>
      </> : fullBleedArt ? (() => {
						const albumOrFolderLabel = (currentMeta.album && currentMeta.album !== "<unknown>" ? currentMeta.album : "") || currentEntry.folderPath.split("/").pop() || "";
						return <div className="relative flex flex-1 flex-col overflow-hidden bg-zinc-950 text-white select-none">
        {!ignoreTrackArt && currentMeta.coverUrl ? <img src={currentMeta.coverUrl} alt={currentMeta.title} referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover select-none" /> : <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-zinc-900 via-[#0d0d12] to-black">
          <Music className="h-24 w-24 text-zinc-700/60" />
        </div>}
        <div aria-hidden="true" className={`pointer-events-none absolute inset-0 transition-all duration-300 ${showPlayerLiveLyrics ? "bg-black/65 backdrop-blur-md" : "bg-gradient-to-b from-black/55 via-black/25 to-black/80"}`} />
        <div onClick={() => {
										if (showFullBleedMenu) {
											setShowFullBleedMenu(false);
											return;
										}
										if (showPlayerLiveLyrics) return;
										if (!playerTouchLocked) setShowArtControls((s) => !s);
									}} className="relative z-10 flex min-h-0 flex-1 flex-col justify-between px-5 pt-5 pb-6">
          <div onClick={(e) => e.stopPropagation()} className={`flex shrink-0 items-center justify-between transition-opacity duration-200 ${showArtControls || showPlayerLiveLyrics ? "opacity-100" : "opacity-85"}`}>
            <button type="button" onClick={() => {
													if (playerTouchLocked) return;
													setShowNowPlayingQueue(true);
												}} aria-label="Playing queue" title="Queue" className={`flex h-11 w-11 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 ${playerTouchLocked ? "opacity-40" : ""}`}>
              <ListMusic className="h-6 w-6 drop-shadow" />
            </button>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => {
														if (playerTouchLocked) return;
														setShowPlayerLiveLyrics((v) => !v);
													}} aria-label={showPlayerLiveLyrics ? "Hide scrolling lyrics" : "Show live scrolling lyrics"} title="Live Lyrics" className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold backdrop-blur-md transition-all ${showPlayerLiveLyrics ? "border-amber-300/60 bg-amber-400/25 text-amber-200 shadow-lg" : hasCurrentTrackLyrics ? "border-white/25 bg-black/35 text-white hover:bg-white/15" : "border-white/15 bg-black/25 text-white/75 hover:bg-white/10"} ${playerTouchLocked ? "opacity-40" : ""}`}>
                <AlignCenter className="h-4 w-4" />
                <span>Lyrics</span>
              </button>
              <button type="button" onClick={() => {
														if (playerTouchLocked) return;
														setFullBleedMode(false);
													}} aria-label="Switch to card layout" title="Card Player" className={`flex h-11 w-11 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <Minimize2 className="h-5 w-5 drop-shadow" />
              </button>
            </div>
          </div>
          {showPlayerLiveLyrics ? <div onClick={(e) => e.stopPropagation()} className="my-3 min-h-[180px] flex-1 overflow-hidden">
            <LiveLyricsView rawLyrics={activePcLyricsSource} trackId={currentTrackId} currentTime={currentTime} duration={currentEffectiveDuration} isPlaying={isPlaying} isViewingPlayingTrack={true} playbackRate={isCurrentAudiobook ? audiobookSpeed : audioSettings.playbackSpeed} accentLight={theme.accentLight} accentColor={theme.accent} accentContrastText={theme.accentContrastText} textColor="#ffffff" mutedTextColor="rgba(255,255,255,0.7)" subtleBorderColor="rgba(255,255,255,0.18)" pillBgColor="rgba(0,0,0,0.42)" variant="overlay" onSeek={onSeek} onRequestEdit={() => openLyricsForEntry(currentEntry, true)} onRequestImport={() => {
														openLyricsForEntry(currentEntry, false);
														setTimeout(() => {
															lyricsFileInputRef.current?.click();
														}, 60);
													}} />
          </div> : <div className="flex min-h-[120px] flex-1 flex-col justify-end pb-3">
            {currentLiveLyricLine && <button type="button" onClick={(e) => {
															e.stopPropagation();
															if (!playerTouchLocked) setShowPlayerLiveLyrics(true);
														}} className="mx-auto max-w-sm rounded-2xl border border-white/15 bg-black/45 px-4 py-2 text-center backdrop-blur-md transition-transform hover:bg-black/60 active:scale-[0.99]">
              <p className="line-clamp-2 text-sm font-semibold leading-snug text-white drop-shadow">
                {currentLiveLyricLine}
              </p>
              {nextLiveLyricLine && <p className="mt-0.5 truncate text-[11px] text-white/60">
                {nextLiveLyricLine}
              </p>}
            </button>}
          </div>}
          <div className={`space-y-5 transition-opacity duration-200 ${showArtControls || showPlayerLiveLyrics ? "opacity-100" : "pointer-events-none opacity-0"}`}>
            <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => {
																if (playerTouchLocked) return;
																onSeek(Math.max(0, currentTime - 10));
															}} aria-label="Rewind 10 seconds" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white transition-transform hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <Rewind className="h-6 w-6 fill-white drop-shadow" />
              </button>
              <div className="min-w-0 flex-1 text-center">
                <h2 className="line-clamp-2 text-[19px] font-bold leading-snug tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
                  {currentMeta.title}
                </h2>
                <p className="mt-1 truncate text-sm font-medium text-white/85 drop-shadow">
                  {currentMeta.artist || "<unknown>"}
                </p>
                {albumOrFolderLabel && <p className="mt-0.5 truncate text-xs text-white/75 drop-shadow">
                  {albumOrFolderLabel}
                </p>}
              </div>
              <button type="button" onClick={() => {
																if (playerTouchLocked) return;
																onSeek(Math.min(currentEffectiveDuration || currentTime + 10, currentTime + 10));
															}} aria-label="Forward 10 seconds" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white transition-transform hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <FastForward className="h-6 w-6 fill-white drop-shadow" />
              </button>
            </div>
            <div data-sheet-no-drag="true" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} className={`flex items-center gap-3 ${playerTouchLocked ? "pointer-events-none opacity-50" : ""}`}>
              <span className="w-11 shrink-0 text-left font-mono text-xs font-medium text-white/90 tabular-nums drop-shadow">
                {formatDuration(currentTime)}
              </span>
              <div className="min-w-0 flex-1">
                <SteadyScrubber value={currentTime} max={currentEffectiveDuration > 0 ? currentEffectiveDuration : 1} onChange={(t) => {
																	if (!playerTouchLocked) onSeek(t);
																}} accentColor="#ffffff" trackClassName="bg-transparent" trackStyle={{ backgroundColor: "rgba(255, 255, 255, 0.28)" }} thumbBorderColor="#ffffff" ariaLabel="Seek audio position" />
              </div>
              <span className="w-11 shrink-0 text-right font-mono text-xs font-medium text-white/90 tabular-nums drop-shadow">
                {formatDuration(currentEffectiveDuration)}
              </span>
            </div>
            <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-between px-2 pt-1">
              <button type="button" onClick={() => {
																if (!playerTouchLocked) onToggleFavorite(currentEntry.id);
															}} aria-label="Toggle favorite" className={`flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <Heart className={`h-6 w-6 drop-shadow ${currentMeta.isFavorite ? "fill-rose-500 text-rose-500" : "text-white/90"}`} />
              </button>
              <button type="button" onClick={() => {
																if (!playerTouchLocked) onPrevTrack();
															}} aria-label="Previous track" className={`flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <SkipBack className="h-7 w-7 fill-white drop-shadow" />
              </button>
              <button type="button" onClick={() => {
																if (!playerTouchLocked) onTogglePlayPause();
															}} aria-label={isPlaying ? "Pause" : "Play"} className={`flex h-16 w-16 items-center justify-center rounded-full text-white transition-transform hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-45" : ""}`}>
                {isPlaying ? <Pause className="h-10 w-10 fill-white drop-shadow-lg" /> : <Play className="ml-1 h-10 w-10 fill-white drop-shadow-lg" />}
              </button>
              <button type="button" onClick={() => {
																if (!playerTouchLocked) onNextTrack();
															}} aria-label="Next track" className={`flex h-12 w-12 items-center justify-center rounded-full hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <SkipForward className="h-7 w-7 fill-white drop-shadow" />
              </button>
              <button type="button" onClick={() => {
																if (!playerTouchLocked) setPlaylistPickerTrackIds([currentEntry.id]);
															}} aria-label="Add to playlist" title="Add to Playlist" className={`flex h-12 w-12 items-center justify-center rounded-full text-white/90 hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "opacity-40" : ""}`}>
                <ListPlus className="h-6 w-6 drop-shadow" />
              </button>
            </div>
            <div onClick={(e) => e.stopPropagation()} className="relative flex items-center justify-between pt-2">
              <button type="button" onClick={() => {
															setShowFullBleedMenu(false);
															setPlayerTouchLocked((locked) => !locked);
														}} aria-label={playerTouchLocked ? "Unlock touch controls" : "Lock touch controls"} title={playerTouchLocked ? "Tap to unlock controls" : "Lock screen controls"} className={`flex h-11 items-center gap-2 rounded-full px-3 transition-colors hover:bg-white/10 active:scale-90 ${playerTouchLocked ? "bg-amber-400/20 text-amber-300" : "text-white/80"}`}>
                {playerTouchLocked ? <LockOpen className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
                {playerTouchLocked && <span className="text-xs font-semibold">Locked · Tap to unlock</span>}
              </button>
              <div className="relative">
                <button type="button" onClick={() => {
																if (playerTouchLocked) return;
																setShowFullBleedMenu((o) => !o);
															}} className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white ${playerTouchLocked ? "opacity-40" : ""}`}>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Fang of Justice</span>
                </button>
                {showFullBleedMenu && !playerTouchLocked && <div className="absolute right-0 bottom-11 z-40 w-48 rounded-2xl border border-zinc-800 bg-[#141418]/95 p-1.5 shadow-2xl backdrop-blur-md">
                  <button type="button" onClick={() => {
																		setShowFullBleedMenu(false);
																		setPlayerSheetOpen(false);
																	}} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                    <ChevronDown className="h-4 w-4 text-zinc-400" />
                    <span>Back to Songs</span>
                  </button>
                  <button type="button" onClick={() => {
																		setShowFullBleedMenu(false);
																		openLyricsForEntry(currentEntry, false);
																	}} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                    <FileText className="h-4 w-4 text-amber-300" />
                    <span>Lyrics</span>
                  </button>
                  <button type="button" onClick={() => {
																		setShowFullBleedMenu(false);
																		setShowSleepTimerModal(true);
																	}} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                    <Timer className="h-4 w-4 text-zinc-400" />
                    <span>Sleep Timer</span>
                  </button>
                  <button type="button" onClick={() => {
																		setShowFullBleedMenu(false);
																		onOpenArtworkEditor(currentEntry);
																	}} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                    <Tag className="h-4 w-4 text-zinc-400" />
                    <span>Art & Tags</span>
                  </button>
                  <button type="button" onClick={() => {
																		setShowFullBleedMenu(false);
																		setAudioSettingsSubView("main");
																		setShowAudioSettings(true);
																	}} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                    <SlidersHorizontal className="h-4 w-4 text-violet-400" />
                    <span>Audio & Equalizer</span>
                  </button>
                  <button type="button" onClick={() => {
																		setShowFullBleedMenu(false);
																		setShowPlayerSettings(true);
																	}} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800">
                    <Settings className="h-4 w-4 text-zinc-400" />
                    <span>Player Settings</span>
                  </button>
                </div>}
              </div>
            </div>
          </div>
        </div>
      </div>;
					})() : <>
        <div className="shrink-0 pt-2.5 pb-1">
          <div className="mx-auto mb-2.5 h-1.5 w-11 rounded-full" style={{ backgroundColor: effectivePalette.subtleBorder }} />
          <div className="flex items-center justify-between px-4">
            <button type="button" onClick={() => setPlayerSheetOpen(false)} aria-label="Collapse now playing" className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10">
              <ChevronDown className="h-6 w-6" />
            </button>
            <span className="font-mono text-[11px] font-medium uppercase tracking-widest" style={{ color: effectivePalette.mutedText }}>
              {isCurrentAudiobook ? `Audiobook · ${audiobookSpeed}×` : "Now Playing"}
            </span>
            <div className="flex items-center gap-0.5">
              <button type="button" onClick={() => setShowPlayerLiveLyrics((v) => !v)} aria-label={showPlayerLiveLyrics ? "Show album art" : "Show live scrolling lyrics"} title="Live Scrolling Lyrics" className="flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors hover:bg-black/10" style={showPlayerLiveLyrics ? {
													backgroundColor: theme.accent,
													color: theme.accentContrastText
												} : {
													color: hasCurrentTrackLyrics ? theme.accentLight : effectivePalette.mutedText
												}}>
                <AlignCenter className="h-4 w-4" />
                <span>Lyrics</span>
              </button>
              <button type="button" onClick={() => setShowSleepTimerModal(true)} aria-label="Sleep timer" title="Sleep Timer" className="flex h-11 items-center gap-1 rounded-full px-2 transition-colors hover:bg-black/10" style={{ color: sleepTimerRemainingSec !== null ? theme.accentLight : effectivePalette.mutedText }}>
                <Timer className="h-4.5 w-4.5" />
                {sleepTimerRemainingSec !== null && <span className="font-mono text-[11px] font-semibold tabular-nums">
                  {formatCountdown(sleepTimerRemainingSec)}
                </span>}
              </button>
              <button type="button" onClick={() => {
													setShowArtControls(true);
													setFullBleedMode(true);
												}} aria-label="Expand artwork full-screen" title="Full-Screen Art" className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: effectivePalette.mutedText }}>
                <Maximize2 className="h-4.5 w-4.5" />
              </button>
            </div>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col justify-between px-6 pt-2 pb-4">
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-2">
            {showPlayerLiveLyrics ? <div className="h-[300px] sm:h-[330px] w-full max-w-md overflow-hidden rounded-2xl border p-3.5 shadow-xl" style={{
										backgroundColor: effectivePalette.bgSecondary,
										borderColor: effectivePalette.subtleBorder
									}}>
              <LiveLyricsView rawLyrics={activePcLyricsSource} trackId={currentTrackId} currentTime={currentTime} duration={currentEffectiveDuration} isPlaying={isPlaying} isViewingPlayingTrack={true} playbackRate={isCurrentAudiobook ? audiobookSpeed : audioSettings.playbackSpeed} accentLight={theme.accentLight} accentColor={theme.accent} accentContrastText={theme.accentContrastText} textColor={effectivePalette.text} mutedTextColor={effectivePalette.mutedText} subtleBorderColor={effectivePalette.subtleBorder} pillBgColor={effectivePalette.pillBg} variant="stage" onSeek={onSeek} onRequestEdit={() => openLyricsForEntry(currentEntry, true)} onRequestImport={() => {
											openLyricsForEntry(currentEntry, false);
											setTimeout(() => {
												lyricsFileInputRef.current?.click();
											}, 60);
										}} />
            </div> : <>
              <button type="button" onClick={() => setShowPlayerLiveLyrics(true)} aria-label="Show live scrolling lyrics" className="aspect-square w-full max-w-[290px] sm:max-w-[320px] overflow-hidden rounded-2xl shadow-2xl transition-transform active:scale-[0.99]" style={{
											backgroundColor: effectivePalette.bgSecondary,
											border: `1px solid ${effectivePalette.subtleBorder}`
										}}>
                {!ignoreTrackArt && currentMeta.coverUrl ? <img src={currentMeta.coverUrl} alt={currentMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <div className="flex h-full w-full flex-col items-center justify-center">
                  <Music className="h-20 w-20 opacity-40" />
                  {ignoreTrackArt && <span className="mt-2 font-mono text-[11px]" style={{ color: effectivePalette.mutedText }}>Art hidden by settings</span>}
                </div>}
              </button>
              {currentLiveLyricLine && <button type="button" onClick={() => setShowPlayerLiveLyrics(true)} className="mt-2.5 w-full max-w-[320px] rounded-xl border px-3 py-1.5 text-center transition-colors hover:bg-black/15" style={{
											backgroundColor: effectivePalette.bgSecondary,
											borderColor: effectivePalette.subtleBorder
										}}>
                <p className="truncate text-xs font-semibold" style={{ color: theme.accentLight }}>
                  ♪ {currentLiveLyricLine}
                </p>
                {nextLiveLyricLine && <p className="truncate text-[11px]" style={{ color: effectivePalette.mutedText }}>
                  {nextLiveLyricLine}
                </p>}
              </button>}
            </>}
          </div>
          <div className="mx-auto w-full max-w-md space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                <button type="button" onClick={() => onToggleFavorite(currentEntry.id)} aria-label={currentMeta.isFavorite ? "Remove from favorites" : "Add to favorites"} className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10">
                  <Heart className={`h-5 w-5 ${currentMeta.isFavorite ? "fill-rose-500 text-rose-500" : ""}`} style={currentMeta.isFavorite ? undefined : { color: effectivePalette.mutedText }} />
                </button>
                <button type="button" onClick={() => setActionTrack(currentEntry)} aria-label={`More options for ${currentMeta.title}`} className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: effectivePalette.mutedText }}>
                  <EllipsisVertical className="h-5 w-5" />
                </button>
              </div>
              <div className="min-w-0 flex-1 text-right">
                <h2 className="truncate font-display text-xl font-semibold leading-snug sm:text-2xl" style={{ color: effectivePalette.text }}>
                  {currentMeta.title}
                </h2>
                <p className="mt-0.5 truncate text-sm font-medium" style={{ color: effectivePalette.mutedText }}>
                  {currentMeta.artist}
                </p>
              </div>
            </div>
            <div data-sheet-no-drag="true" className="space-y-1.5">
              <SteadyScrubber value={currentTime} max={currentEffectiveDuration > 0 ? currentEffectiveDuration : 1} onChange={onSeek} accentColor={wallpaperActive ? theme.accentLight : effectivePalette.trackFill} trackClassName="bg-transparent" trackStyle={{ backgroundColor: effectivePalette.trackBg }} thumbBorderColor={wallpaperActive ? theme.accentLight : effectivePalette.trackFill} ariaLabel="Seek audio position" />
              <div className="flex items-center justify-between font-mono text-xs font-medium tabular-nums" style={{ color: effectivePalette.mutedText }}>
                <span>
                  {formatDuration(currentTime)}
                </span>
                <span>
                  {formatDuration(currentEffectiveDuration)}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <button type="button" onClick={onToggleShuffle} aria-label={`Shuffle ${shuffle ? "On" : "Off"}`} className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: shuffle ? theme.accentLight : effectivePalette.mutedText }}>
                <Shuffle className="h-5 w-5" />
              </button>
              <button type="button" onClick={onPrevTrack} aria-label="Previous track" className="flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90 hover:bg-black/10" style={{ color: effectivePalette.text }}>
                <SkipBack className="h-7 w-7 fill-current" />
              </button>
              <button type="button" onClick={onTogglePlayPause} aria-label={isPlaying ? "Pause" : "Play"} className="flex h-16 w-16 items-center justify-center rounded-2xl shadow-xl transition-transform active:scale-95" style={{
													backgroundColor: wallpaperActive ? theme.accent : effectivePalette.pillBg,
													border: `2px solid ${wallpaperActive ? theme.accentBorder : effectivePalette.subtleBorder}`,
													color: wallpaperActive ? theme.accentContrastText : effectivePalette.text
												}}>
                {isPlaying ? <Pause className="h-8 w-8 fill-current" /> : <Play className="ml-1 h-8 w-8 fill-current" />}
              </button>
              <button type="button" onClick={onNextTrack} aria-label="Next track" className="flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90 hover:bg-black/10" style={{ color: effectivePalette.text }}>
                <SkipForward className="h-7 w-7 fill-current" />
              </button>
              <button type="button" onClick={onCycleRepeat} aria-label={`Repeat: ${repeatMode}`} className="relative flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: repeatMode !== "off" ? theme.accentLight : effectivePalette.mutedText }}>
                <Repeat className="h-5 w-5" />
                {repeatMode === "one" && <span className="absolute right-2 top-2 font-mono text-[9px] font-bold" style={{ color: theme.accentLight }}>1</span>}
              </button>
            </div>
            {isCurrentAudiobook && showAudiobookBookmarks && <div data-sheet-no-drag="true" className="rounded-2xl border p-3" style={{
											backgroundColor: effectivePalette.bgSecondary,
											borderColor: effectivePalette.subtleBorder
										}}>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                  Bookmarks (
                  {((_currentMeta$bookmark = currentMeta.bookmarks) === null || _currentMeta$bookmark === undefined ? undefined : _currentMeta$bookmark.length) || 0}
                  )
                </span>
                <button type="button" onClick={() => onAddAudiobookBookmark(currentEntry.id, currentTime)} className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{
													backgroundColor: theme.accent,
													color: theme.accentContrastText
												}}>
                  <Plus className="h-3 w-3" />
                  <span>
                    {"Mark "}
                    {formatDuration(currentTime)}
                  </span>
                </button>
              </div>
              {!currentMeta.bookmarks || currentMeta.bookmarks.length === 0 ? <p className="py-2 text-xs" style={{ color: effectivePalette.mutedText }}>No bookmarks saved yet. Tap Mark above to save a timestamp.</p> : <div className="steady-scroll max-h-28 space-y-1 overflow-y-auto">
                {currentMeta.bookmarks.map((bm) => <div key={bm.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-black/15">
                  <button type="button" onClick={() => onSeek(bm.timeSec)} className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs">
                    <span className="font-mono font-semibold" style={{ color: theme.accentLight }}>
                      {formatDuration(bm.timeSec)}
                    </span>
                    <span className="truncate">
                      {bm.label}
                    </span>
                  </button>
                  <button type="button" onClick={() => onDeleteAudiobookBookmark(currentEntry.id, bm.id)} aria-label={`Delete bookmark ${bm.label}`} className="flex h-7 w-7 items-center justify-center rounded-full opacity-70 hover:bg-black/20 hover:opacity-100">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>)}
              </div>}
            </div>}
          </div>
        </div>
        <div className="flex h-14 shrink-0 items-center justify-between px-4 sm:px-6" style={{ borderTop: `1px solid ${effectivePalette.subtleBorder}` }}>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setShowPlayerSettings(true)} aria-label="Player settings" className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: effectivePalette.mutedText }}>
              <Settings className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => {
											setAudioSettingsSubView("main");
											setShowAudioSettings(true);
										}} aria-label="Audio & Equalizer" className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: effectivePalette.mutedText }}>
              <SlidersHorizontal className="h-4.5 w-4.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {isCurrentAudiobook ? <>
              <button type="button" onClick={() => onSeek(Math.max(0, currentTime - 15))} aria-label="Rewind 15 seconds" className="flex min-h-[34px] items-center gap-1 rounded-lg px-2 font-mono text-[11px] font-semibold" style={{
												backgroundColor: effectivePalette.pillBg,
												color: effectivePalette.text
											}}>
                <RotateCcw className="h-3 w-3" />
                <span>15s</span>
              </button>
              <button type="button" onClick={cycleAudiobookSpeed} aria-label={`Audiobook speed ${audiobookSpeed}x`} className="flex min-h-[34px] items-center rounded-lg px-2.5 font-mono text-[11px] font-bold" style={{
												backgroundColor: theme.accent,
												color: theme.accentContrastText
											}}>
                {audiobookSpeed}
                ×
              </button>
              <button type="button" onClick={() => onSeek(Math.min(currentEffectiveDuration || currentTime + 30, currentTime + 30))} aria-label="Forward 30 seconds" className="flex min-h-[34px] items-center gap-1 rounded-lg px-2 font-mono text-[11px] font-semibold" style={{
												backgroundColor: effectivePalette.pillBg,
												color: effectivePalette.text
											}}>
                <span>30s</span>
                <RotateCw className="h-3 w-3" />
              </button>
              <button type="button" onClick={() => setShowAudiobookBookmarks((v) => !v)} aria-label="Toggle bookmarks list" className="flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium" style={{
												backgroundColor: showAudiobookBookmarks ? theme.accent : effectivePalette.pillBg,
												color: showAudiobookBookmarks ? theme.accentContrastText : effectivePalette.text
											}}>
                <Bookmark className="h-3 w-3" />
                <span>
                  {((_currentMeta$bookmark2 = currentMeta.bookmarks) === null || _currentMeta$bookmark2 === undefined ? undefined : _currentMeta$bookmark2.length) || 0}
                </span>
              </button>
              {ambientAudioConfig && onUpdateAmbientAudioConfig && <button type="button" onClick={() => {
												setAmbienceSearch("");
												setShowAmbienceModal(true);
											}} aria-label="Background ambience song" className="flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium" style={{
												backgroundColor: ambientAudioConfig.enabled && ambientAudioConfig.trackId ? theme.accent : effectivePalette.pillBg,
												color: ambientAudioConfig.enabled && ambientAudioConfig.trackId ? theme.accentContrastText : effectivePalette.text
											}}>
                <Music className={`h-3 w-3 ${isAmbientPlaying ? "animate-pulse" : ""}`} />
                <span>Ambience</span>
              </button>}
            </> : <span className="font-mono text-[11px]" style={{ color: effectivePalette.mutedText }}>
              {"Queue · "}
              {queueIds.length}
              {" tracks"}
            </span>}
          </div>
          <button type="button" onClick={() => setShowNowPlayingQueue(true)} aria-label="Playing queue" className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/10" style={{ color: effectivePalette.mutedText }}>
            <ListMusic className="h-4.5 w-4.5" />
          </button>
        </div>
      </>}
    </div>
  </div>}
  <input ref={audiobookUploadInputRef} type="file" multiple accept={AUDIO_FILE_ACCEPT} className="hidden" onChange={(e) => {
					const files = e.target.files;
					const target = uploadTargetFolderRef.current;
					uploadTargetFolderRef.current = undefined;
					if (files && files.length > 0) onUploadAudioFiles(files, target, {
						allowVideos: false,
						markAsAudiobook: false
					});
					e.target.value = "";
				}} />
  <input ref={manualAudiobookUploadInputRef} type="file" multiple accept={AUDIO_FILE_ACCEPT} className="hidden" onChange={(e) => {
					const files = e.target.files;
					if (files && files.length > 0) onUploadAudioFiles(files, undefined, {
						allowVideos: false,
						markAsAudiobook: true
					});
					e.target.value = "";
				}} />
  <input ref={phoneFolderScanInputRef} type="file" multiple webkitdirectory="" directory="" className="hidden" onChange={(e) => {
					const files = e.target.files;
					if (files && files.length > 0) onScanFallbackDirectory(files);
					e.target.value = "";
				}} />
  <input ref={uploadFolderInputRef} type="file" multiple webkitdirectory="" directory="" className="hidden" onChange={(e) => {
					const files = e.target.files;
					const target = uploadTargetFolderRef.current;
					uploadTargetFolderRef.current = undefined;
					if (files && files.length > 0) onUploadAudioFiles(files, target, { allowVideos: false });
					e.target.value = "";
				}} />
  {actionTrack && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4" onClick={() => setActionTrack(null)}>
    <div className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#141418] p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
      <div className="mb-3 flex items-center gap-3 border-b border-zinc-800 pb-3">
        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-900 flex items-center justify-center">
          {!ignoreTrackArt && getMeta(actionTrack).coverUrl ? <img src={getMeta(actionTrack).coverUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-5 w-5 text-zinc-600" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">
            {getMeta(actionTrack).title}
          </p>
          <p className="truncate font-mono text-xs text-zinc-400">
            {actionTrack.extension.toUpperCase()}
            {" · "}
            {formatBytes(actionTrack.size)}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        <button type="button" onClick={() => {
									onAddToQueue(actionTrack.id, true);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <Play className="h-4 w-4 text-violet-400" />
          <span>Play next</span>
        </button>
        <button type="button" onClick={() => {
									onAddToQueue(actionTrack.id, false);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <ListMusic className="h-4 w-4 text-zinc-400" />
          <span>Add to queue</span>
        </button>
        <button type="button" onClick={() => {
									onOpenArtworkEditor(actionTrack);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <PenLine className="h-4 w-4 text-violet-400" />
          <span>Modify artwork & tags (on phone)</span>
        </button>
        <button type="button" onClick={() => {
									const target = actionTrack;
									setActionTrack(null);
									openLyricsForEntry(target, false);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <FileText className="h-4 w-4 text-amber-400" />
          <span>
            {((_getMeta$lyrics = getMeta(actionTrack).lyrics) === null || _getMeta$lyrics === undefined ? undefined : _getMeta$lyrics.trim()) ? "Lyrics (View / Edit)" : "Add Lyrics"}
          </span>
        </button>
        <button type="button" onClick={() => {
									onToggleFavorite(actionTrack.id);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <Heart className={`h-4 w-4 ${getMeta(actionTrack).isFavorite ? "fill-rose-500 text-rose-500" : "text-zinc-400"}`} />
          <span>
            {getMeta(actionTrack).isFavorite ? "Remove from Favorites" : "Add to Favorites"}
          </span>
        </button>
        <button type="button" onClick={() => {
									setPlaylistPickerTrackIds([actionTrack.id]);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <Plus className="h-4 w-4 text-zinc-400" />
          <span>Add to playlist</span>
        </button>
        {onSetTracksAudiobook && <button type="button" onClick={() => {
									const currentlyBook = Boolean(getMeta(actionTrack).isAudiobook);
									onSetTracksAudiobook([actionTrack.id], !currentlyBook);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <BookOpen className="h-4 w-4 text-orange-400" />
          <span>
            {getMeta(actionTrack).isAudiobook ? "Move back to Songs" : "Move to Audiobooks (hide from Songs)"}
          </span>
        </button>}
        {onSetSongAsAmbience && !getMeta(actionTrack).isAudiobook && <button type="button" onClick={() => {
									onSetSongAsAmbience(actionTrack.id);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm text-zinc-100 hover:bg-zinc-800">
          <span className="flex items-center gap-3">
            <Music className="h-4 w-4 text-sky-400" />
            <span>Play as ambience in background</span>
          </span>
          {ambientAudioConfig?.trackId === actionTrack.id && ambientAudioConfig?.enabled && <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] text-sky-300">Active</span>}
        </button>}
        {onSetSongAsBackground && !getMeta(actionTrack).isAudiobook && <button type="button" onClick={() => {
									onSetSongAsBackground(actionTrack.id);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <Wallpaper className="h-4 w-4 text-sky-400" />
          <span>Put song cover as wallpaper</span>
        </button>}
        {selectedPlaylistId && !((_playlists$find3 = playlists.find((p) => p.id === selectedPlaylistId)) === null || _playlists$find3 === undefined ? undefined : _playlists$find3.isSmart) && <button type="button" onClick={() => {
									onRemoveTrackFromPlaylist(selectedPlaylistId, actionTrack.id);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-amber-300 hover:bg-zinc-800">
          <X className="h-4 w-4" />
          <span>Remove from this playlist</span>
        </button>}
        {Boolean(getMeta(actionTrack).isAudiobook) && ((getMeta(actionTrack).resumePositionSec || 0) > 0 || getMeta(actionTrack).completed) && <button type="button" onClick={() => {
									onResetAudiobookProgress(actionTrack.id);
									setActionTrack(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-orange-300 hover:bg-zinc-800">
          <RotateCcw className="h-4 w-4" />
          <span>Reset audiobook progress</span>
        </button>}
        <button type="button" onClick={() => {
									const target = actionTrack;
									setActionTrack(null);
									onDeleteFile(target);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-red-400 hover:bg-red-950/40">
          <Trash2 className="h-4 w-4" />
          <span>Delete file</span>
        </button>
      </div>
    </div>
  </div>}
  {showNewPlaylistModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setShowNewPlaylistModal(false)}>
    <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
						e.preventDefault();
						if (!newPlaylistName.trim()) return;
						onCreatePlaylist(newPlaylistName.trim());
						setNewPlaylistName("");
						setShowNewPlaylistModal(false);
					}} className="w-full max-w-sm space-y-4 rounded-2xl border border-zinc-800 bg-[#141418] p-5">
      <h3 className="font-display text-base font-semibold text-white">New Playlist</h3>
      <input type="text" value={newPlaylistName} onChange={(e) => setNewPlaylistName(e.target.value)} placeholder="Playlist name" autoFocus className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-white focus:border-violet-500 focus:outline-none" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setShowNewPlaylistModal(false)} className="min-h-[44px] rounded-xl px-4 text-sm text-zinc-400 hover:text-white">Cancel</button>
        <button type="submit" className="min-h-[44px] rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500">Create</button>
      </div>
    </form>
  </div>}
  {playlistPickerTrackIds && playlistPickerTrackIds.length > 0 && (() => {
					const pickingAudiobooks = playlistPickerTrackIds.some((id) => Boolean(trackMetaMap[id]?.isAudiobook));
					const nonSmartPlaylists = playlists.filter((p) => !p.isSmart).sort((a, b) => {
						const aMatch = isAudiobookPlaylistItem(a) === pickingAudiobooks ? 0 : 1;
						const bMatch = isAudiobookPlaylistItem(b) === pickingAudiobooks ? 0 : 1;
						return aMatch - bMatch;
					});
					return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => {
					setPlaylistPickerTrackIds(null);
					setQuickPlaylistName("");
				}}>
    <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm space-y-3 rounded-2xl border border-zinc-800 bg-[#141418] p-5">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-base font-semibold text-white">
          {pickingAudiobooks ? (playlistPickerTrackIds.length === 1 ? "Add audiobook to playlist" : `Add ${playlistPickerTrackIds.length} audiobooks to playlist`) : (playlistPickerTrackIds.length === 1 ? "Add to playlist" : `Add ${playlistPickerTrackIds.length} songs to playlist`)}
        </h3>
      </div>
      <form onSubmit={(e) => {
								e.preventDefault();
								const name = quickPlaylistName.trim();
								if (!name) return;
								if (onCreatePlaylistWithTracks) onCreatePlaylistWithTracks(name, playlistPickerTrackIds, { isAudiobookPlaylist: pickingAudiobooks || undefined });
								else onCreatePlaylist(name, { isAudiobookPlaylist: pickingAudiobooks || undefined });
								setQuickPlaylistName("");
								setPlaylistPickerTrackIds(null);
								smartPick.exitPickMode();
							}} className="flex items-center gap-2">
        <input type="text" value={quickPlaylistName} onChange={(e) => setQuickPlaylistName(e.target.value)} placeholder={pickingAudiobooks ? "New audiobook playlist name..." : "New playlist name..."} className="min-h-[42px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none" />
        <button type="submit" disabled={!quickPlaylistName.trim()} className="min-h-[42px] shrink-0 rounded-xl bg-violet-600 px-3.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40 whitespace-nowrap">Create & Add</button>
      </form>
      {nonSmartPlaylists.length > 0 && <div className="max-h-52 space-y-1 overflow-y-auto border-t border-zinc-800/80 pt-2 steady-scroll">
        {nonSmartPlaylists.map((pl) => <button key={pl.id} type="button" onClick={() => {
									if (onAddTracksToPlaylist) onAddTracksToPlaylist(pl.id, playlistPickerTrackIds);
									else for (const id of playlistPickerTrackIds) onAddTrackToPlaylist(pl.id, id);
									setPlaylistPickerTrackIds(null);
									setQuickPlaylistName("");
									if (playlistPickerTrackIds.length > 1) smartPick.exitPickMode();
								}} className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">
              {pl.name}
            </span>
            {isAudiobookPlaylistItem(pl) && <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] uppercase text-amber-300">Audiobook</span>}
          </span>
          <span className="shrink-0 font-mono text-xs text-zinc-500">
            {resolvePlaylistEntries(pl).length}
          </span>
        </button>)}
      </div>}
      <button type="button" onClick={() => {
								setPlaylistPickerTrackIds(null);
								setQuickPlaylistName("");
							}} className="min-h-[44px] w-full rounded-xl border border-zinc-800 text-sm text-zinc-300 hover:bg-zinc-900">Close</button>
    </div>
  </div>;
				})()}
  {showSmartGeneratorModal && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowSmartGeneratorModal(false)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Generate Smart Playlists" className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <h3 className="font-display text-base font-semibold text-white">Generate Smart Playlists</h3>
        </div>
        <button type="button" onClick={() => setShowSmartGeneratorModal(false)} aria-label="Close" className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="steady-scroll flex-1 space-y-4 overflow-y-auto p-5">
        <div>
          <p className="mb-1.5 text-xs font-medium text-zinc-400">Group tracks automatically by</p>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            {(
										[
											{
												id: "artist",
												label: "Artist",
												icon: <User className="h-3.5 w-3.5" />
											},
											{
												id: "album",
												label: "Album",
												icon: <Disc3 className="h-3.5 w-3.5" />
											},
											{
												id: "genre",
												label: "Genre",
												icon: <Tag className="h-3.5 w-3.5" />
											}
										] as Array<{ id: SmartGroupBy; label: string; icon: ReactNode }>
									).map((opt) => <button key={opt.id} type="button" onClick={() => {
											setGeneratorGroupBy(opt.id);
											setGeneratorDeselectedKeys({});
										}} className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors ${generatorGroupBy === opt.id ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-200"}`}>
              {opt.icon}
              <span>
                {opt.label}
              </span>
            </button>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setGeneratorMinTracks(1)} className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium ${generatorMinTracks === 1 ? "bg-zinc-100 text-zinc-950" : "border border-zinc-800 text-zinc-400 hover:text-white"}`}>1+ tracks</button>
            <button type="button" onClick={() => setGeneratorMinTracks(2)} className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium ${generatorMinTracks === 2 ? "bg-zinc-100 text-zinc-950" : "border border-zinc-800 text-zinc-400 hover:text-white"}`}>2+ tracks</button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
            <input type="checkbox" checked={generatorIncludeUnknown} onChange={(e) => setGeneratorIncludeUnknown(e.target.checked)} className="h-4 w-4 accent-violet-500" />
            <span>Include unknown / untagged</span>
          </label>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">
              Matching groups (
              {generatorCandidateGroups.length}
              )
            </span>
            {generatorCandidateGroups.length > 0 && <button type="button" onClick={() => {
												if (generatorCandidateGroups.every((g) => !generatorDeselectedKeys[g.key])) {
													const map: Record<string, boolean> = {};
													for (const g of generatorCandidateGroups) map[g.key] = true;
													setGeneratorDeselectedKeys(map);
												} else setGeneratorDeselectedKeys({});
											}} className="text-xs font-medium text-violet-400 hover:text-violet-300">
              {generatorCandidateGroups.every((g) => !generatorDeselectedKeys[g.key]) ? "Deselect all" : "Select all"}
            </button>}
          </div>
          {generatorCandidateGroups.length === 0 ? <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-400">
            {generatorGroupBy === "genre" && !generatorIncludeUnknown ? "No genre tags found in your track metadata yet. Enable \"Include unknown / untagged\" above or assign genres via a track’s 3-dot menu → Modify artwork & tags." : "No groups match the current filter rules. Try switching to 1+ tracks or enabling unknown/untagged tracks."}
          </div> : <div className="max-h-64 divide-y divide-zinc-900 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 steady-scroll">
            {generatorCandidateGroups.map((grp) => {
											const checked = !generatorDeselectedKeys[grp.key];
											return <button key={`gen-${grp.groupBy}-${grp.key}`} type="button" onClick={() => setGeneratorDeselectedKeys((prev) => ({
													...prev,
													[grp.key]: checked
												}))} className="flex min-h-[54px] w-full items-center gap-3 px-3 py-2 text-left hover:bg-zinc-900/70">
              <div className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${checked ? "border-violet-500 bg-violet-600 text-white" : "border-zinc-700 bg-zinc-900"}`}>
                {checked && <Check className="h-3.5 w-3.5" />}
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
                {!ignoreTrackArt && grp.coverUrl ? <img src={grp.coverUrl} alt={grp.label} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-100">
                  {formatSmartPlaylistName(grp.groupBy, grp.label)}
                </p>
                <p className="truncate font-mono text-[11px] text-zinc-500">
                  {grp.entries.length}
                  {" "}
                  {grp.entries.length === 1 ? "track" : "tracks"}
                  {grp.totalDuration > 0 ? ` · ${formatDuration(grp.totalDuration)}` : ""}
                </p>
              </div>
              {grp.savedPlaylist && <span className="shrink-0 rounded-md bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] text-violet-300">Sync</span>}
            </button>;
										})}
          </div>}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3.5">
        <button type="button" onClick={() => setShowSmartGeneratorModal(false)} className="min-h-[44px] rounded-xl px-4 text-sm text-zinc-400 hover:text-white">Cancel</button>
        <button type="button" disabled={generatorCandidateGroups.filter((g) => !generatorDeselectedKeys[g.key]).length === 0} onClick={() => {
									const chosen = generatorCandidateGroups.filter((g) => !generatorDeselectedKeys[g.key]);
									if (chosen.length === 0) return;
									onSaveSmartPlaylists(chosen.map((g) => ({
										name: formatSmartPlaylistName(g.groupBy, g.label),
										trackIds: g.entries.map((e) => e.id),
										smartRule: {
											groupBy: g.groupBy,
											value: g.key
										}
									})));
									setSmartGroupBy(generatorGroupBy);
									setShowSmartGeneratorModal(false);
								}} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40">
          <Sparkles className="h-4 w-4" />
          <span>
            Generate (
            {generatorCandidateGroups.filter((g) => !generatorDeselectedKeys[g.key]).length}
            )
          </span>
        </button>
      </div>
    </div>
  </div>}
  {showPlayerSettings && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowPlayerSettings(false)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Player settings" className="max-h-[88dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <Settings className="h-4 w-4 text-amber-400" />
          <h3 className="font-display text-base font-semibold text-white">Player Settings</h3>
        </div>
        <button type="button" onClick={() => setShowPlayerSettings(false)} aria-label="Close settings" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <button type="button" onClick={() => {
								setShowPlayerSettings(false);
								setAudioSettingsSubView("main");
								setShowAudioSettings(true);
							}} className="flex w-full items-center justify-between gap-3 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3.5 py-3 text-left hover:bg-violet-500/15">
        <div className="flex min-w-0 items-center gap-3">
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-violet-400" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">Audio</p>
            <p className="truncate text-[11px] text-zinc-400">
              {"Speed & pitch, Focus Level "}
              {audioSettings.audioFocusLevel}
              , Gapless, Fade, Decoder, Equalizer
            </p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-violet-300" />
      </button>
      <button type="button" onClick={toggleIgnoreTrackArt} className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-3 text-left hover:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-3">
          <EyeOff className="h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">Ignore Song Art</p>
            <p className="text-[11px] text-zinc-400">Hide embedded & custom album covers across player views</p>
          </div>
        </div>
        <span className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${ignoreTrackArt ? "bg-amber-500 justify-end" : "bg-zinc-700 justify-start"}`}>
          <span className="h-5 w-5 rounded-full bg-white shadow" />
        </span>
      </button>
      {onChangeDeviceLayoutMode && <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {isPcLayout ? <Monitor className="h-4 w-4 shrink-0 text-violet-400" /> : <Smartphone className="h-4 w-4 shrink-0 text-violet-400" />}
            <div>
              <span className="block text-sm font-medium text-zinc-100">Device Dimension</span>
              <span className="block text-[11px] text-zinc-400">
                {"Active: "}
                {isPcLayout ? "PC Widescreen" : "Android Mobile"}
              </span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
									[
										{
											id: "auto",
											label: "Auto"
										},
										{
											id: "pc",
											label: "PC"
										},
										{
											id: "android",
											label: "Android"
										}
									] as Array<{ id: DeviceLayoutMode; label: string }>
								).map((opt) => <button key={opt.id} type="button" onClick={() => onChangeDeviceLayoutMode(opt.id)} className={`min-h-[36px] rounded-xl border text-xs font-medium transition-colors ${deviceLayoutMode === opt.id ? "border-violet-500/60 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
            {opt.label}
          </button>)}
        </div>
      </div>}
      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
        <div className="flex items-center gap-3">
          <Volume2 className="h-4 w-4 shrink-0 text-zinc-400" />
          <SteadyScrubber value={volume} min={0} max={1} step={.01} ariaLabel="Volume" onChange={onChangeVolume} />
          <span className="w-10 text-right font-mono text-xs text-zinc-400">
            {Math.round(volume * 100)}
            %
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onToggleShuffle} className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border text-xs font-medium transition-colors ${shuffle ? "border-amber-500/50 bg-amber-500/15 text-amber-300" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
            <Shuffle className="h-4 w-4" />
            <span>
              {"Shuffle: "}
              {shuffle ? "On" : "Off"}
            </span>
          </button>
          <button type="button" onClick={onCycleRepeat} className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border text-xs font-medium transition-colors ${repeatMode !== "off" ? "border-amber-500/50 bg-amber-500/15 text-amber-300" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
            <Repeat className="h-4 w-4" />
            <span>
              {"Repeat: "}
              {repeatMode === "off" ? "Off" : repeatMode === "all" ? "All" : "One"}
            </span>
          </button>
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100">
          <div className="min-w-0">
            <p className="font-medium text-zinc-100">Sort Library</p>
            <p className="text-[11px] text-zinc-400">Folder tree, A–Z, date added, year, size or plays</p>
          </div>
          <SortControl value={sortState} onChange={handleSortChange} options={[
											"folder",
											"alpha",
											"dateAdded",
											"year",
											"size",
											"plays"
										]} accent="amber" customAccentHex={wallpaperActive ? theme.accentLight : undefined} customAccentSoftBg={wallpaperActive ? theme.accentSoftBg : undefined} compact />
        </div>
        <button type="button" onClick={() => {
										smartPick.togglePickMode();
										setShowPlayerSettings(false);
									}} className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-left text-sm text-zinc-100 hover:bg-zinc-900">
          <span className="flex items-center gap-3">
            <ListChecks className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <span className="block font-medium text-zinc-100">Smart Pick (Select Many)</span>
              <span className="block text-[11px] text-zinc-400">Show checkboxes or long-press & drag finger over items</span>
            </span>
          </span>
          <span className="font-mono text-[11px] text-amber-300">
            {smartPick.pickMode ? "On" : "Off"}
          </span>
        </button>
        <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onScanPhoneSongs(() => {
											var _phoneFolderScanInput3;
											return (_phoneFolderScanInput3 = phoneFolderScanInputRef.current) === null || _phoneFolderScanInput3 === undefined ? undefined : _phoneFolderScanInput3.click();
										});
									}} disabled={scanningPhone} className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-left text-sm text-zinc-100 hover:bg-zinc-900 disabled:opacity-60">
          <span className="flex items-center gap-3">
            <RefreshCw className={`h-4 w-4 shrink-0 text-amber-400 ${scanningPhone ? "animate-spin" : ""}`} />
            <span>
              <span className="block font-medium text-zinc-100">Scan Phone Songs</span>
              <span className="block text-[11px] text-zinc-400">Find all audio files across internal phone folders</span>
            </span>
          </span>
          <span className="font-mono text-[11px] text-zinc-400">
            {scanningPhone ? "Scanning" : "Scan"}
          </span>
        </button>
        <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Timer className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="text-sm font-medium text-zinc-100">Sleep Timer</span>
              {sleepTimerRemainingSec !== null && <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                {formatCountdown(sleepTimerRemainingSec)}
              </span>}
            </div>
            <button type="button" onClick={() => {
													setShowPlayerSettings(false);
													setShowSleepTimerModal(true);
												}} className="rounded-lg px-2 py-1 font-mono text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-amber-300">Custom</button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[
												15,
												30,
												45,
												60
											].map((mins) => <button key={mins} type="button" onClick={() => onStartSleepTimer(mins)} className="min-h-[38px] rounded-xl border border-zinc-800 bg-zinc-900 px-2 font-mono text-xs font-medium text-zinc-200 transition-colors hover:border-amber-500/50 hover:bg-amber-500/15 hover:text-amber-300 active:scale-95">
              {mins}
              m
            </button>)}
          </div>
          {sleepTimerRemainingSec !== null && <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button type="button" onClick={() => onExtendSleepTimer(5)} className="min-h-[36px] rounded-xl border border-amber-500/35 bg-amber-500/15 px-3 font-mono text-xs font-semibold text-amber-200 hover:bg-amber-500/25">+5m</button>
            <button type="button" onClick={onCancelSleepTimer} className="min-h-[36px] rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-red-300">Turn Off</button>
          </div>}
        </div>
        {ambientAudioConfig && onUpdateAmbientAudioConfig && <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Music className={`h-4 w-4 shrink-0 text-sky-400 ${isAmbientPlaying ? "animate-pulse" : ""}`} />
              <div className="min-w-0">
                <span className="block text-sm font-medium text-zinc-100">Background Ambience Song</span>
                <span className="block truncate text-[11px] text-zinc-400">
                  {ambientAudioConfig.trackId && entryMap[ambientAudioConfig.trackId] ? `${getMeta(entryMap[ambientAudioConfig.trackId]).title}${isAmbientPlaying ? " · Playing" : ""}` : "Play a song softly behind audiobooks"}
                </span>
              </div>
            </div>
            <button type="button" onClick={() => {
													if (!ambientAudioConfig.trackId) {
														setShowPlayerSettings(false);
														setAmbienceSearch("");
														setShowAmbienceModal(true);
													} else onUpdateAmbientAudioConfig({
														...ambientAudioConfig,
														enabled: !ambientAudioConfig.enabled
													});
												}} aria-label={ambientAudioConfig.enabled ? "Disable ambience" : "Enable ambience"} className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${ambientAudioConfig.enabled && ambientAudioConfig.trackId ? "justify-end bg-sky-500" : "justify-start bg-zinc-700"}`}>
              <span className="h-5 w-5 rounded-full bg-white shadow" />
            </button>
          </div>
          {ambientAudioConfig.trackId && <div className="space-y-2.5 border-t border-zinc-800/80 pt-2.5">
            <div>
              <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                <span>Ambience Volume</span>
                <span className="font-mono">
                  {Math.round(ambientAudioConfig.volume * 100)}
                  %
                </span>
              </div>
              <input type="range" min={0} max={100} value={Math.round(ambientAudioConfig.volume * 100)} onChange={(e) => onUpdateAmbientAudioConfig({
														...ambientAudioConfig,
														volume: Number(e.target.value) / 100
													})} className="w-full accent-sky-400" />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
														[
															{
																id: "with-audiobook",
																label: "Audiobook"
															},
															{
																id: "while-playing",
																label: "Any Audio"
															},
															{
																id: "always",
																label: "Always On"
															}
														] as Array<{ id: AmbientAudioConfig["playMode"]; label: string }>
													).map((m) => <button key={m.id} type="button" onClick={() => onUpdateAmbientAudioConfig({
															...ambientAudioConfig,
															enabled: true,
															playMode: m.id
														})} className={`min-h-[34px] rounded-xl border px-1.5 text-[11px] font-medium transition-colors ${ambientAudioConfig.playMode === m.id ? "border-sky-500/60 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
                {m.label}
              </button>)}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => onUpdateAmbientAudioConfig({
															...ambientAudioConfig,
															loop: !ambientAudioConfig.loop
														})} className={`min-h-[32px] rounded-xl border px-3 text-[11px] font-medium ${ambientAudioConfig.loop ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-400"}`}>
                {"Loop: "}
                {ambientAudioConfig.loop ? "On" : "Off"}
              </button>
              <div className="flex items-center gap-1">
                {[
															.75,
															.85,
															1,
															1.15
														].map((spd) => <button key={spd} type="button" onClick={() => onUpdateAmbientAudioConfig({
																...ambientAudioConfig,
																playbackRate: spd
															})} className={`min-h-[32px] rounded-lg border px-2 font-mono text-[10px] font-medium ${Math.abs(ambientAudioConfig.playbackRate - spd) < .02 ? "border-sky-500/50 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white"}`}>
                  {spd}
                  ×
                </button>)}
              </div>
            </div>
          </div>}
          <button type="button" onClick={() => {
												setShowPlayerSettings(false);
												setAmbienceSearch("");
												setShowAmbienceModal(true);
											}} className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-medium text-sky-300 hover:bg-zinc-800">
            <Music className="h-3.5 w-3.5" />
            <span>
              {ambientAudioConfig.trackId ? "Change Background Ambience Song" : "Pick Song for Background Ambience"}
            </span>
          </button>
        </div>}
        {wallpaperConfig && onUpdateWallpaperConfig && <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Wallpaper className="h-4 w-4 shrink-0 text-sky-400" />
              <div>
                <span className="block text-sm font-medium text-zinc-100">Background Wallpaper (Visual)</span>
                <span className="block text-[11px] text-zinc-400">
                  {wallpaperConfig.scope === "off" ? "Off — using dark theme" : wallpaperConfig.source === "current-song" ? "Following playing song art" : wallpaperConfig.source === "pinned-song" && wallpaperConfig.songTrackId ? `Pinned: ${entryMap[wallpaperConfig.songTrackId] ? getMeta(entryMap[wallpaperConfig.songTrackId]).title : "Selected song"}` : "Using 4K / GIF wallpaper"}
                </span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button type="button" onClick={() => onUpdateWallpaperConfig({
														...wallpaperConfig,
														scope: "off"
													})} className={`min-h-[36px] rounded-xl border text-xs font-medium transition-colors ${wallpaperConfig.scope === "off" ? "border-sky-500/60 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>Off</button>
            <button type="button" onClick={() => onUpdateWallpaperConfig({
														...wallpaperConfig,
														source: "current-song",
														songTrackId: null,
														scope: wallpaperConfig.scope === "off" ? "audio" : wallpaperConfig.scope
													})} className={`min-h-[36px] rounded-xl border text-xs font-medium transition-colors ${wallpaperConfig.scope !== "off" && wallpaperConfig.source === "current-song" ? "border-sky-500/60 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>Follow Song</button>
            <button type="button" onClick={() => {
														if (wallpaperConfig.activeWallpaperId) onUpdateWallpaperConfig({
															...wallpaperConfig,
															source: "wallpaper",
															songTrackId: null,
															scope: wallpaperConfig.scope === "off" ? "audio" : wallpaperConfig.scope
														});
														else {
															setShowPlayerSettings(false);
															onOpenWorkspace("wallpapers");
														}
													}} className={`min-h-[36px] rounded-xl border text-xs font-medium transition-colors ${wallpaperConfig.scope !== "off" && (wallpaperConfig.source || "wallpaper") === "wallpaper" ? "border-sky-500/60 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>Wallpaper</button>
          </div>
          {wallpaperConfig.scope !== "off" && <div className="space-y-2.5 border-t border-zinc-800/80 pt-2.5">
            {(() => {
              const driverPlId = activePlaylistId || wallpaperConfig.selectedPlaylistId || null;
              const matchedRule = driverPlId ? (wallpaperConfig.playlistRules || []).find((r) => r.enabled && r.playlistId === driverPlId) : null;
              const activeFolderName = matchedRule
                ? (matchedRule.folderId === "all" ? "All Wallpapers" : wallpaperFolders.find((f) => f.id === matchedRule.folderId)?.name || "Folder")
                : wallpaperConfig.activeFolderId
                  ? wallpaperFolders.find((f) => f.id === wallpaperConfig.activeFolderId)?.name || "Folder"
                  : "All Wallpapers";
              const mins = matchedRule ? matchedRule.intervalMinutes : (wallpaperConfig.rotationEnabled ? (wallpaperConfig.rotationIntervalMinutes || 1) : 0);
              const fmtMins = mins <= 0 ? "Manual" : mins % 1440 === 0 ? `Every ${mins / 1440}d` : mins % 60 === 0 ? `Every ${mins / 60}h` : `Every ${mins}m`;
              return (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2 text-[11px] text-zinc-300">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-zinc-100">
                      {matchedRule ? `Playlist rule: ${activeFolderName}` : `Folder: ${activeFolderName}`}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-400">
                      {fmtMins}
                    </p>
                  </div>
                  {onRotateWallpaperNow && (
                    <button type="button" onClick={() => onRotateWallpaperNow()} className="flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700">
                      <SkipForward className="h-3 w-3 text-sky-300" />
                      <span>Next</span>
                    </button>
                  )}
                </div>
              );
            })()}
            <div>
              <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                <span>Background Dimming</span>
                <span className="font-mono">
                  {wallpaperConfig.dimOpacity}
                  %
                </span>
              </div>
              <input type="range" min={0} max={90} value={wallpaperConfig.dimOpacity} onChange={(e) => onUpdateWallpaperConfig({
														...wallpaperConfig,
														dimOpacity: Number(e.target.value)
													})} className="w-full accent-sky-400" />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                <span>Background Blur</span>
                <span className="font-mono">
                  {wallpaperConfig.blurPx}
                  px
                </span>
              </div>
              <input type="range" min={0} max={24} value={wallpaperConfig.blurPx} onChange={(e) => onUpdateWallpaperConfig({
														...wallpaperConfig,
														blurPx: Number(e.target.value)
													})} className="w-full accent-sky-400" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => onUpdateWallpaperConfig({
															...wallpaperConfig,
															fit: wallpaperConfig.fit === "cover" ? "contain" : "cover"
														})} className="min-h-[34px] rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800">
                {"Fit: "}
                {wallpaperConfig.fit === "cover" ? "Fill Screen" : "Fit Whole Art"}
              </button>
              <button type="button" onClick={() => onUpdateWallpaperConfig({
															...wallpaperConfig,
															scope: wallpaperConfig.scope === "global" ? "audio" : "global"
														})} className="min-h-[34px] rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800">
                {"Scope: "}
                {wallpaperConfig.scope === "global" ? "Everywhere" : "Player"}
              </button>
            </div>
          </div>}
          <button type="button" onClick={() => {
												setShowPlayerSettings(false);
												onOpenWorkspace("wallpapers");
											}} className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-medium text-sky-300 hover:bg-zinc-800">
            <Wallpaper className="h-3.5 w-3.5" />
            <span>Wallpaper Folders, Timers & Playlist Rules</span>
          </button>
        </div>}
        {currentEntry && <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onOpenArtworkEditor(currentEntry);
									}} className="flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 hover:bg-zinc-900">
          <PenLine className="h-4 w-4 text-amber-400" />
          <span>Modify Audio Artwork & Tags</span>
        </button>}
        <button type="button" onClick={() => {
										var _uploadFolderInputRef3;
										setShowPlayerSettings(false);
										uploadTargetFolderRef.current = undefined;
										(_uploadFolderInputRef3 = uploadFolderInputRef.current) === null || _uploadFolderInputRef3 === undefined || _uploadFolderInputRef3.click();
									}} className="flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 hover:bg-zinc-900">
          <Upload className="h-4 w-4 text-amber-400" />
          <span>Upload Music Folder</span>
        </button>
        <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										setShowLinksSheet(true);
									}} className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 hover:bg-zinc-900">
          <span className="flex items-center gap-3">
            <Link2 className="h-4 w-4 text-sky-400" />
            <span>Saved Links</span>
          </span>
          {savedLinks.length > 0 && <span className="font-mono text-xs text-zinc-400">
            {savedLinks.length}
          </span>}
        </button>
        {!wallpaperConfig && <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onOpenWorkspace("wallpapers");
									}} className="flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-100 hover:bg-zinc-900">
          <Wallpaper className="h-4 w-4 text-sky-400" />
          <span>4K / GIF Wallpapers</span>
        </button>}
        <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onOpenPermissions();
									}} className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-left text-sm text-zinc-100 hover:bg-zinc-900">
          <span className="flex items-center gap-3">
            <FolderOpen className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <span className="block font-medium text-zinc-100">Storage & Permissions</span>
              <span className="block font-mono text-[10px] uppercase tracking-wider text-amber-300/90">THE RECONING OF ALL THINGS</span>
            </span>
          </span>
          <span className="font-mono text-[11px] text-zinc-400">
            {hasLiveFolder ? "Live" : "Setup"}
          </span>
        </button>
        {audioEntries.length > 0 && <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onRescanOriginalMetadata();
									}} className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 text-left text-sm text-zinc-100 hover:bg-amber-500/20">
          <span className="flex items-center gap-3">
            <RefreshCw className="h-4 w-4 shrink-0 text-amber-300" />
            <span>
              <span className="block font-medium text-amber-100">Re-scan Original Art & Dates</span>
              <span className="block text-[11px] text-amber-200/75">Extract embedded covers & restore file dates for all tracks</span>
            </span>
          </span>
        </button>}
        <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onOpenGestureSecurity();
									}} className="flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-left text-sm text-zinc-100 hover:bg-zinc-900">
          <span className="flex items-center gap-3">
            {gestureLockEnabled ? <Lock className="h-4 w-4 shrink-0 text-amber-300" /> : <ShieldCheck className="h-4 w-4 shrink-0 text-amber-300" />}
            <span>
              <span className="block font-medium text-zinc-100">Gesture Lock & Folder Vault</span>
              <span className="block text-[11px] text-zinc-400">Protect PDF reader, sensitive folders & export HTML</span>
            </span>
          </span>
          <span className="font-mono text-[11px] text-amber-300">
            {gestureLockEnabled ? "On" : "Off"}
          </span>
        </button>
        {onOpenBackupRestore && <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onOpenBackupRestore("backup");
									}} className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-950/20 px-3.5 text-left text-sm text-zinc-100 hover:bg-emerald-950/35">
          <span className="flex items-center gap-3">
            <ArchiveRestore className="h-4 w-4 shrink-0 text-emerald-300" />
            <span>
              <span className="block font-medium text-white">Backup & Restore</span>
              <span className="block text-[11px] text-emerald-200/80">Settings, play counts & timestamps, folders, playlists & queue</span>
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-emerald-300" />
        </button>}
        <button type="button" onClick={() => {
										setShowPlayerSettings(false);
										onExportStandaloneHtml();
									}} className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-cyan-500/35 bg-cyan-950/25 px-3.5 text-left text-sm text-zinc-100 hover:bg-cyan-950/40">
          <span className="flex items-center gap-3">
            <FileCode2 className="h-4 w-4 shrink-0 text-cyan-300" />
            <span>
              <span className="block font-medium text-white">Download Offline HTML</span>
              <span className="block text-[11px] text-cyan-200/80">Save self-contained fang-of-justice.html to your device</span>
            </span>
          </span>
          <Download className="h-4 w-4 shrink-0 text-cyan-300" />
        </button>
        <PWAInstallButton variant="row" />
      </div>
    </div>
  </div>}
  {showLinksSheet && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowLinksSheet(false)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Saved Links" className="flex max-h-[88dvh] w-full max-w-2xl flex-col rounded-t-3xl border border-zinc-800 bg-[#0d0d11] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-sky-400" />
          <h3 className="font-display text-base font-semibold text-white">Saved Links</h3>
        </div>
        <button type="button" onClick={() => setShowLinksSheet(false)} aria-label="Close links" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="steady-scroll flex-1 overflow-y-auto">
        <PdfLinksPanel links={savedLinks} pdfEntries={pdfEntries} onSaveLink={onSaveLink} onDeleteLink={onDeleteLink} onOpenPdf={(pdf) => {
								setShowLinksSheet(false);
								onOpenPdf(pdf);
							}} />
      </div>
    </div>
  </div>}
  {showNowPlayingQueue && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowNowPlayingQueue(false)}>
    <div onClick={(e) => e.stopPropagation()} className="flex max-h-[80dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div>
          <h3 className="font-display text-base font-semibold text-white">Playing Queue</h3>
          <p className="font-mono text-xs text-zinc-400">
            {queueIds.length}
            {" tracks"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {queueIds.length > 0 && <button type="button" onClick={onClearQueue} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-red-400">Clear</button>}
          <button type="button" onClick={() => setShowNowPlayingQueue(false)} aria-label="Close queue" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="steady-scroll flex-1 divide-y divide-zinc-900 overflow-y-auto">
        {queueIds.length === 0 ? <p className="px-6 py-12 text-center text-sm text-zinc-500">Queue is empty.</p> : queueIds.map((id, idx) => {
							const entry = entryMap[id];
							if (!entry) return null;
							const meta = getMeta(entry);
							const isCurrent = id === currentTrackId;
							return <div key={`npq-${id}-${idx}`} className={`flex min-h-[56px] items-center gap-3 px-4 py-2 ${isCurrent ? "bg-amber-500/15" : ""}`}>
          <button type="button" onClick={() => onPlayTrack(id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900">
              {!ignoreTrackArt && meta.coverUrl ? <img src={meta.coverUrl} alt={meta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className={`truncate text-sm font-medium ${isCurrent ? "text-amber-300" : "text-zinc-100"}`}>
                {meta.title}
              </p>
              <p className="truncate text-xs text-zinc-400">
                {meta.artist}
              </p>
            </div>
          </button>
          <button type="button" onClick={() => onRemoveFromQueue(idx)} aria-label="Remove from queue" className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-red-400">
            <X className="h-4 w-4" />
          </button>
        </div>;
						})}
      </div>
    </div>
  </div>}
  {lyricsModalEntry && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setLyricsModalEntry(null)} role="dialog" aria-modal="true" aria-label="Song lyrics">
    <div onClick={(e) => e.stopPropagation()} className={`flex w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl ${!lyricsEditing && parsedModalLyrics.lines.length > 0 ? "h-[min(82dvh,640px)]" : "max-h-[85dvh]"}`}>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800 px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-base font-semibold text-white">
            {getMeta(lyricsModalEntry).title}
          </h3>
          <p className="truncate text-xs text-zinc-400">
            {getMeta(lyricsModalEntry).artist !== "<unknown>" ? getMeta(lyricsModalEntry).artist : "Lyrics"}
            {parsedModalLyrics.hasTimestamps && !lyricsEditing ? " · Synced" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => {
											var _lyricsFileInputRef$c;
											return (_lyricsFileInputRef$c = lyricsFileInputRef.current) === null || _lyricsFileInputRef$c === undefined ? undefined : _lyricsFileInputRef$c.click();
										}} className="flex h-9 items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800" title="Import .lrc or .txt lyrics file">
            <Upload className="h-3.5 w-3.5" />
            <span>.lrc</span>
          </button>
          <button type="button" onClick={() => {
											setLyricsStatusMsg(null);
											setLyricsEditing((v) => !v);
										}} className={`flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-medium transition-colors ${lyricsEditing ? "bg-zinc-800 text-zinc-200 hover:bg-zinc-700" : "bg-violet-600 text-white hover:bg-violet-500"}`}>
            <PenLine className="h-3.5 w-3.5" />
            <span>
              {lyricsEditing ? "View" : "Edit"}
            </span>
          </button>
          <button type="button" onClick={() => setLyricsModalEntry(null)} aria-label="Close lyrics" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <input ref={lyricsFileInputRef} type="file" accept=".lrc,.txt,text/plain" className="hidden" onChange={async (e) => {
									var _e$target$files2;
									const f = (_e$target$files2 = e.target.files) === null || _e$target$files2 === undefined ? undefined : _e$target$files2[0];
									e.target.value = "";
									if (!f) return;
									try {
										const txt = (await f.text()).replace(/^\uFEFF/, "").trim();
										setLyricsDraft(txt);
										setLyricsEditing(true);
										setLyricsStatusMsg(`Loaded ${f.name}. Tap Save to write to song.`);
									} catch {
										setLyricsStatusMsg("Could not read lyrics file.");
									}
								}} />
      </div>
      <div className={`min-h-0 flex-1 px-5 py-4 ${!lyricsEditing && parsedModalLyrics.lines.length > 0 ? "flex flex-col overflow-hidden" : "steady-scroll overflow-y-auto"}`}>
        {lyricsEditing ? <div className="space-y-3">
          <textarea rows={12} value={lyricsDraft} onChange={(e) => setLyricsDraft(e.target.value)} className="steady-scroll w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-3 text-sm leading-relaxed text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder={"Type or paste lyrics here...\n\nSynced .lrc example:\n[00:12.40] First line of the song\n[00:18.00] Second line of the song"} />
          {lyricsStatusMsg && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            {lyricsStatusMsg}
          </p>}
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setLyricsDraft("")} disabled={!lyricsDraft.trim() || lyricsSaving} className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-zinc-800 px-3 text-xs font-medium text-zinc-400 hover:border-red-500/40 hover:text-red-400 disabled:opacity-40">
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
            <button type="button" disabled={lyricsSaving || !onSaveTrackLyrics} onClick={async () => {
											if (!onSaveTrackLyrics || !lyricsModalEntry) return;
											setLyricsSaving(true);
											setLyricsStatusMsg(null);
											try {
												const res = await onSaveTrackLyrics(lyricsModalEntry.id, lyricsDraft.trim());
												setLyricsEditing(false);
												setLyricsStatusMsg((res === null || res === undefined ? undefined : res.wroteToStorage) ? "Saved lyrics to device storage (song date preserved)." : "Saved lyrics in library (song date preserved).");
											} finally {
												setLyricsSaving(false);
											}
										}} className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              <Check className="h-4 w-4" />
              <span>
                {lyricsSaving ? "Saving..." : "Save Lyrics"}
              </span>
            </button>
          </div>
        </div> : parsedModalLyrics.lines.length === 0 ? <div className="flex flex-col items-center justify-center py-12 text-center">
          <FileText className="mb-3 h-10 w-10 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-200">No lyrics added yet</p>
          <p className="mt-1 max-w-xs text-xs text-zinc-400">Paste plain text or import a synced .lrc file to display lyrics here.</p>
          <div className="mt-5 flex items-center gap-2.5">
            <button type="button" onClick={() => setLyricsEditing(true)} className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
              <PenLine className="h-4 w-4" />
              <span>Add Lyrics</span>
            </button>
            <button type="button" onClick={() => {
											var _lyricsFileInputRef$c2;
											return (_lyricsFileInputRef$c2 = lyricsFileInputRef.current) === null || _lyricsFileInputRef$c2 === undefined ? undefined : _lyricsFileInputRef$c2.click();
										}} className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 hover:bg-zinc-800">
              <Upload className="h-4 w-4" />
              <span>Import .lrc / .txt</span>
            </button>
          </div>
        </div> : <LiveLyricsView rawLyrics={activeModalLyricsSource} trackId={lyricsModalEntry.id} currentTime={currentTime} duration={lyricsModalEntry.id === currentTrackId ? currentEffectiveDuration : getMeta(lyricsModalEntry).duration || 0} isPlaying={isPlaying} isViewingPlayingTrack={lyricsModalEntry.id === currentTrackId} playbackRate={isCurrentAudiobook ? audiobookSpeed : audioSettings.playbackSpeed} accentLight="#fbbf24" accentColor="#d97706" accentContrastText="#ffffff" textColor="#f4f4f5" mutedTextColor="#a1a1aa" subtleBorderColor="rgba(255,255,255,0.14)" pillBgColor="rgba(255,255,255,0.08)" variant="modal" statusMessage={lyricsStatusMsg} onSeek={onSeek} onStartAtTime={(sec) => onPlayTrack(lyricsModalEntry.id, undefined, { startAtSec: sec })} />}
      </div>
    </div>
  </div>}
  <VideoPlayerModal entry={playingVideoEntry} videoPlaylist={sortedVideoEntries} deviceSubtitles={subtitleEntries} accentColor={wallpaperActive ? theme.accentLight : "#38bdf8"} onSelectVideo={(next) => setPlayingVideoEntry(next)} onProgressUpdated={() => setVideoProgressVersion((v) => v + 1)} onClose={() => { setPlayingVideoEntry(null); setVideoProgressVersion((v) => v + 1); }} />
  {showSleepTimerModal && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowSleepTimerModal(false)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Sleep Timer" className="w-full max-w-md space-y-4 rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-amber-400" />
          <h3 className="font-display text-base font-semibold text-white">Sleep Timer</h3>
        </div>
        <button type="button" onClick={() => setShowSleepTimerModal(false)} aria-label="Close sleep timer" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      {sleepTimerRemainingSec !== null ? <div className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-center">
        <p className="font-mono text-[11px] uppercase tracking-wider text-amber-300">Pausing playback in</p>
        <p className="font-mono text-4xl font-bold tabular-nums text-white">
          {formatCountdown(sleepTimerRemainingSec)}
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={() => onExtendSleepTimer(5)} className="min-h-[42px] rounded-xl border border-amber-500/40 bg-amber-500/20 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/30">+5 min</button>
          <button type="button" onClick={() => {
											onCancelSleepTimer();
											setShowSleepTimerModal(false);
										}} className="min-h-[42px] rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 hover:text-red-300">Cancel Timer</button>
        </div>
      </div> : <p className="text-xs text-zinc-400">Choose how long to play before Fang of Justice automatically pauses.</p>}
      <div>
        <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500">Quick Presets</p>
        <div className="grid grid-cols-4 gap-2">
          {[
								5,
								10,
								15,
								30,
								45,
								60,
								90,
								120
							].map((mins) => <button key={mins} type="button" onClick={() => {
									onStartSleepTimer(mins);
									setShowSleepTimerModal(false);
								}} className="min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950 px-2 font-mono text-xs font-medium text-zinc-200 transition-colors hover:border-amber-500/50 hover:bg-amber-500/15 hover:text-amber-300">
            {mins >= 60 ? `${mins / 60 === 1.5 ? "1.5h" : `${mins / 60}h`}` : `${mins}m`}
          </button>)}
        </div>
      </div>
      <form onSubmit={(e) => {
								e.preventDefault();
								const parsed = parseInt(customSleepMinutes, 10);
								if (!Number.isFinite(parsed) || parsed <= 0) return;
								onStartSleepTimer(parsed);
								setShowSleepTimerModal(false);
							}} className="space-y-2 border-t border-zinc-800 pt-3">
        <label htmlFor="custom-sleep-minutes" className="block font-mono text-[11px] uppercase tracking-wider text-zinc-500">Custom Duration (minutes)</label>
        <div className="flex items-center gap-2">
          <input id="custom-sleep-minutes" type="number" min={1} max={480} value={customSleepMinutes} onChange={(e) => setCustomSleepMinutes(e.target.value)} className="min-h-[44px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 font-mono text-sm text-white outline-none focus:border-amber-500" />
          <button type="submit" className="min-h-[44px] rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-amber-400">Start Timer</button>
        </div>
      </form>
    </div>
  </div>}
  {showAddAudiobookModal && onSetTracksAudiobook && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowAddAudiobookModal(false)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Add Audiobooks from Songs" className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-orange-400" />
          <div>
            <h3 className="font-display text-base font-semibold text-white">Add Audiobooks Manually</h3>
            <p className="text-[11px] text-zinc-400">Selected tracks will move to Audiobooks and hide from normal Songs</p>
          </div>
        </div>
        <button type="button" onClick={() => setShowAddAudiobookModal(false)} aria-label="Close" className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="border-b border-zinc-800/80 px-5 py-3">
        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input type="text" value={audiobookPickSearch} onChange={(e) => setAudiobookPickSearch(e.target.value)} placeholder="Search songs to move to Audiobooks..." className="min-h-[40px] w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
          {audiobookPickSearch && <button type="button" onClick={() => setAudiobookPickSearch("")} aria-label="Clear search" className="text-zinc-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>
      <div className="steady-scroll flex-1 divide-y divide-zinc-900 overflow-y-auto px-2 py-1">
        {(() => {
								const q = audiobookPickSearch.trim().toLowerCase();
								const candidates = q ? songEntries.filter((e) => {
									const m = getMeta(e);
									return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
								}) : songEntries;
								if (candidates.length === 0) return <p className="px-4 py-10 text-center text-xs text-zinc-500">No matching tracks available in Songs.</p>;
								return candidates.map((entry) => {
									const m = getMeta(entry);
									const checked = Boolean(audiobookPickSelectedIds[entry.id]);
									return <button key={`pick-book-${entry.id}`} type="button" onClick={() => setAudiobookPickSelectedIds((prev) => ({
											...prev,
											[entry.id]: !checked
										}))} className="flex min-h-[58px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-zinc-900/70">
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${checked ? "border-orange-500 bg-orange-500 text-zinc-950" : "border-zinc-700 bg-zinc-900"}`}>
            {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
          </span>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
            {!ignoreTrackArt && m.coverUrl ? <img src={m.coverUrl} alt={m.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-100">
              {m.title}
            </p>
            <p className="truncate font-mono text-[11px] text-zinc-500">
              {m.artist}
              {m.duration > 0 ? ` · ${formatDuration(m.duration)}` : ""}
            </p>
          </div>
        </button>;
								});
							})()}
      </div>
      {(() => {
							const selectedIds = Object.keys(audiobookPickSelectedIds).filter((id) => audiobookPickSelectedIds[id]);
							return <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3.5">
        <button type="button" onClick={() => setShowAddAudiobookModal(false)} className="min-h-[44px] rounded-xl px-4 text-sm text-zinc-400 hover:text-white">Cancel</button>
        <button type="button" disabled={selectedIds.length === 0} onClick={() => {
										if (selectedIds.length === 0) return;
										onSetTracksAudiobook(selectedIds, true);
										setShowAddAudiobookModal(false);
										setAudiobookPickSelectedIds({});
									}} className="flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-40" style={{
										backgroundImage: accentGradient,
										color: theme.accentContrastText
									}}>
          <BookOpen className="h-4 w-4" />
          <span>
            {"Add "}
            {selectedIds.length > 0 ? `${selectedIds.length} ` : ""}
            to Audiobooks
          </span>
        </button>
      </div>;
						})()}
    </div>
  </div>}
  {showNewAudiobookPlaylistModal && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowNewAudiobookPlaylistModal(false)}>
    <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
			e.preventDefault();
			const name = newAudiobookPlaylistName.trim();
			if (!name) return;
			const pickedIds = audiobookEntries.filter((entry) => Boolean(newAudiobookPlaylistPickIds[entry.id])).map((entry) => entry.id);
			if (pickedIds.length > 0 && onCreatePlaylistWithTracks) {
				onCreatePlaylistWithTracks(name, pickedIds, { isAudiobookPlaylist: true });
			} else {
				onCreatePlaylist(name, { isAudiobookPlaylist: true });
			}
			setNewAudiobookPlaylistName("");
			setNewAudiobookPlaylistPickIds({});
			setNewAudiobookPlaylistSearch("");
			setShowNewAudiobookPlaylistModal(false);
		}} role="dialog" aria-modal="true" aria-label="New Audiobook Playlist" className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <ListMusic className="h-4 w-4 text-amber-400" />
          <div>
            <h3 className="font-display text-base font-semibold text-white">New Audiobook Playlist</h3>
            <p className="text-[11px] text-zinc-400">Name your playlist and optionally pick audiobooks to include</p>
          </div>
        </div>
        <button type="button" onClick={() => setShowNewAudiobookPlaylistModal(false)} aria-label="Close" className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="space-y-3 border-b border-zinc-800/80 px-5 py-3.5">
        <input type="text" value={newAudiobookPlaylistName} onChange={(e) => setNewAudiobookPlaylistName(e.target.value)} placeholder="Audiobook playlist name..." autoFocus className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none" />
        {audiobookEntries.length > 0 && <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3">
            <Search className="h-4 w-4 text-zinc-500" />
            <input type="text" value={newAudiobookPlaylistSearch} onChange={(e) => setNewAudiobookPlaylistSearch(e.target.value)} placeholder="Filter audiobooks..." className="min-h-[38px] w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
          </div>
          <button type="button" onClick={() => {
						const allSelected = audiobookEntries.length > 0 && audiobookEntries.every((entry) => newAudiobookPlaylistPickIds[entry.id]);
						if (allSelected) setNewAudiobookPlaylistPickIds({});
						else {
							const next: Record<string, boolean> = {};
							for (const entry of audiobookEntries) next[entry.id] = true;
							setNewAudiobookPlaylistPickIds(next);
						}
					}} className="min-h-[38px] shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
            {audiobookEntries.every((entry) => newAudiobookPlaylistPickIds[entry.id]) ? "Clear" : "Select All"}
          </button>
        </div>}
      </div>
      {audiobookEntries.length > 0 ? <div className="steady-scroll flex-1 divide-y divide-zinc-900 overflow-y-auto px-2 py-1">
        {(() => {
			const q = newAudiobookPlaylistSearch.trim().toLowerCase();
			const list = q ? audiobookEntries.filter((e) => {
				const m = getMeta(e);
				return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
			}) : audiobookEntries;
			if (list.length === 0) return <p className="px-4 py-8 text-center text-xs text-zinc-500">No matching audiobooks.</p>;
			return list.map((entry) => {
				const m = getMeta(entry);
				const checked = Boolean(newAudiobookPlaylistPickIds[entry.id]);
				return <button key={`new-abpl-${entry.id}`} type="button" onClick={() => setNewAudiobookPlaylistPickIds((prev) => ({
					...prev,
					[entry.id]: !checked
				}))} className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-zinc-900/70">
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${checked ? "border-amber-500 bg-amber-500 text-zinc-950" : "border-zinc-700 bg-zinc-900"}`}>
            {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
          </span>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
            {!ignoreTrackArt && m.coverUrl ? <img src={m.coverUrl} alt={m.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <BookOpen className="h-4 w-4 text-amber-400" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-100">{m.title}</p>
            <p className="truncate font-mono text-[11px] text-zinc-500">
              {m.artist}
              {m.duration > 0 ? ` · ${formatDuration(m.duration)}` : ""}
            </p>
          </div>
        </button>;
			});
		})()}
      </div> : <div className="px-5 py-6 text-center text-xs text-zinc-400">
        You can create this playlist now and add audiobooks anytime after uploading them.
      </div>}
      {(() => {
		const pickedCount = audiobookEntries.filter((entry) => Boolean(newAudiobookPlaylistPickIds[entry.id])).length;
		return <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3.5">
        <button type="button" onClick={() => setShowNewAudiobookPlaylistModal(false)} className="min-h-[44px] rounded-xl px-4 text-sm text-zinc-400 hover:text-white">Cancel</button>
        <button type="submit" disabled={!newAudiobookPlaylistName.trim()} className="flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-40" style={{
			backgroundImage: accentGradient,
			color: theme.accentContrastText
		}}>
          <ListPlus className="h-4 w-4" />
          <span>{pickedCount > 0 ? `Create (${pickedCount})` : "Create Playlist"}</span>
        </button>
      </div>;
	})()}
    </form>
  </div>}
  {addBooksToPlaylistId && (() => {
		const targetPl = playlists.find((p) => p.id === addBooksToPlaylistId);
		if (!targetPl) return null;
		const existingSet = new Set(targetPl.trackIds);
		const candidates = audiobookEntries.filter((e) => !existingSet.has(e.id));
		const q = addBooksPlaylistSearch.trim().toLowerCase();
		const filteredCandidates = q ? candidates.filter((e) => {
			const m = getMeta(e);
			return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
		}) : candidates;
		const allPickedIds = candidates.filter((e) => Boolean(addBooksPlaylistPickIds[e.id])).map((e) => e.id);
		return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setAddBooksToPlaylistId(null)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`Add audiobooks to ${targetPl.name}`} className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-semibold text-white">Add Audiobooks</h3>
          <p className="truncate text-[11px] text-zinc-400">Into "{targetPl.name}"</p>
        </div>
        <button type="button" onClick={() => setAddBooksToPlaylistId(null)} aria-label="Close" className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      {candidates.length > 0 && <div className="border-b border-zinc-800/80 px-5 py-3">
        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input type="text" value={addBooksPlaylistSearch} onChange={(e) => setAddBooksPlaylistSearch(e.target.value)} placeholder="Search audiobooks..." className="min-h-[38px] w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
        </div>
      </div>}
      <div className="steady-scroll flex-1 divide-y divide-zinc-900 overflow-y-auto px-2 py-1">
        {candidates.length === 0 ? <p className="px-4 py-10 text-center text-xs text-zinc-500">All your audiobooks are already in "{targetPl.name}".</p> : filteredCandidates.length === 0 ? <p className="px-4 py-10 text-center text-xs text-zinc-500">No matching audiobooks.</p> : filteredCandidates.map((entry) => {
			const m = getMeta(entry);
			const checked = Boolean(addBooksPlaylistPickIds[entry.id]);
			return <button key={`add-ab-${entry.id}`} type="button" onClick={() => setAddBooksPlaylistPickIds((prev) => ({
				...prev,
				[entry.id]: !checked
			}))} className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-zinc-900/70">
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${checked ? "border-amber-500 bg-amber-500 text-zinc-950" : "border-zinc-700 bg-zinc-900"}`}>
            {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
          </span>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
            {!ignoreTrackArt && m.coverUrl ? <img src={m.coverUrl} alt={m.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <BookOpen className="h-4 w-4 text-amber-400" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-100">{m.title}</p>
            <p className="truncate font-mono text-[11px] text-zinc-500">
              {m.artist}
              {m.duration > 0 ? ` · ${formatDuration(m.duration)}` : ""}
            </p>
          </div>
        </button>;
		})}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3.5">
        <button type="button" onClick={() => setAddBooksToPlaylistId(null)} className="min-h-[44px] rounded-xl px-4 text-sm text-zinc-400 hover:text-white">Cancel</button>
        <button type="button" disabled={allPickedIds.length === 0} onClick={() => {
			if (allPickedIds.length === 0) return;
			if (onAddTracksToPlaylist) onAddTracksToPlaylist(targetPl.id, allPickedIds);
			else for (const id of allPickedIds) onAddTrackToPlaylist(targetPl.id, id);
			setAddBooksPlaylistPickIds({});
			setAddBooksToPlaylistId(null);
		}} className="flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-40" style={{
			backgroundImage: accentGradient,
			color: theme.accentContrastText
		}}>
          <Plus className="h-4 w-4" />
          <span>Add {allPickedIds.length > 0 ? `${allPickedIds.length} ` : ""}to Playlist</span>
        </button>
      </div>
    </div>
  </div>;
	})()}
  {showAmbienceModal && ambientAudioConfig && onUpdateAmbientAudioConfig && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setShowAmbienceModal(false)}>
    <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Background Ambience Song Mixer" className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Music className={`h-4.5 w-4.5 text-sky-400 ${isAmbientPlaying ? "animate-pulse" : ""}`} />
          <div>
            <h3 className="font-display text-base font-semibold text-white">Background Ambience Song</h3>
            <p className="text-[11px] text-zinc-400">
              {!ambientAudioConfig.enabled || !ambientAudioConfig.trackId ? "Off — choose a song below to layer underneath audiobooks" : isAmbientPlaying ? "Playing softly in the background" : ambientAudioConfig.playMode === "with-audiobook" ? "Ready — plays automatically whenever an audiobook plays" : "Ready — plays automatically with main audio"}
            </p>
          </div>
        </div>
        <button type="button" onClick={() => setShowAmbienceModal(false)} aria-label="Close ambience mixer" className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="space-y-3 border-b border-zinc-800/80 bg-zinc-950/80 px-5 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">
              {ambientAudioConfig.trackId && entryMap[ambientAudioConfig.trackId] ? getMeta(entryMap[ambientAudioConfig.trackId]).title : "No ambience song selected"}
            </p>
            {ambientAudioConfig.trackId && entryMap[ambientAudioConfig.trackId] && <p className="truncate text-[11px] text-zinc-400">
              {getMeta(entryMap[ambientAudioConfig.trackId]).artist}
            </p>}
          </div>
          {ambientAudioConfig.trackId && <button type="button" onClick={() => onUpdateAmbientAudioConfig({
											...ambientAudioConfig,
											enabled: !ambientAudioConfig.enabled
										})} className={`min-h-[34px] shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors ${ambientAudioConfig.enabled ? "border-sky-400/60 bg-sky-500 text-zinc-950" : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"}`}>
            {ambientAudioConfig.enabled ? "On" : "Off"}
          </button>}
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
            <span>Ambience Volume</span>
            <span className="font-mono font-semibold text-sky-300">
              {Math.round(ambientAudioConfig.volume * 100)}
              %
            </span>
          </div>
          <input type="range" min={0} max={100} value={Math.round(ambientAudioConfig.volume * 100)} onChange={(e) => onUpdateAmbientAudioConfig({
										...ambientAudioConfig,
										volume: Number(e.target.value) / 100
									})} className="w-full accent-sky-400" />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
										[
											{
												id: "with-audiobook",
												label: "With Audiobook"
											},
											{
												id: "while-playing",
												label: "With Any Audio"
											},
											{
												id: "always",
												label: "Always On"
											}
										] as Array<{ id: AmbientAudioConfig["playMode"]; label: string }>
									).map((mode) => <button key={mode.id} type="button" onClick={() => onUpdateAmbientAudioConfig({
											...ambientAudioConfig,
											enabled: ambientAudioConfig.trackId ? true : ambientAudioConfig.enabled,
											playMode: mode.id
										})} className={`min-h-[34px] rounded-xl border px-2 text-[11px] font-medium transition-colors ${ambientAudioConfig.playMode === mode.id ? "border-sky-500/60 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}>
            {mode.label}
          </button>)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => onUpdateAmbientAudioConfig({
											...ambientAudioConfig,
											loop: !ambientAudioConfig.loop
										})} className={`min-h-[32px] rounded-xl border px-3 text-[11px] font-medium ${ambientAudioConfig.loop ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-400"}`}>
            {"Loop: "}
            {ambientAudioConfig.loop ? "On" : "Off"}
          </button>
          <div className="flex items-center gap-1">
            <span className="mr-1 text-[11px] text-zinc-500">Speed</span>
            {[
											.75,
											.85,
											1,
											1.15
										].map((spd) => <button key={spd} type="button" onClick={() => onUpdateAmbientAudioConfig({
												...ambientAudioConfig,
												playbackRate: spd
											})} className={`min-h-[32px] rounded-lg border px-2 font-mono text-[10px] font-medium ${Math.abs(ambientAudioConfig.playbackRate - spd) < .02 ? "border-sky-500/50 bg-sky-500/20 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white"}`}>
              {spd}
              ×
            </button>)}
          </div>
        </div>
      </div>
      <div className="border-b border-zinc-800/80 px-5 py-2.5">
        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input type="text" value={ambienceSearch} onChange={(e) => setAmbienceSearch(e.target.value)} placeholder="Pick any song to play in background..." className="min-h-[38px] w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
          {ambienceSearch && <button type="button" onClick={() => setAmbienceSearch("")} aria-label="Clear search" className="text-zinc-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>}
        </div>
      </div>
      <div className="steady-scroll flex-1 divide-y divide-zinc-900 overflow-y-auto px-2 py-1">
        {(() => {
								const q = ambienceSearch.trim().toLowerCase();
								const list = q ? songEntries.filter((e) => {
									const m = getMeta(e);
									return m.title.toLowerCase().includes(q) || m.artist.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
								}) : songEntries;
								if (list.length === 0) return <p className="px-4 py-10 text-center text-xs text-zinc-500">No matching songs found in your library.</p>;
								return list.map((entry) => {
									const m = getMeta(entry);
									const isSelected = ambientAudioConfig.trackId === entry.id;
									return <button key={`amb-pick-${entry.id}`} type="button" onClick={() => {
											onUpdateAmbientAudioConfig({
												...ambientAudioConfig,
												enabled: true,
												trackId: entry.id
											});
										}} className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${isSelected ? "bg-sky-500/15" : "hover:bg-zinc-900/70"}`}>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
            {!ignoreTrackArt && m.coverUrl ? <img src={m.coverUrl} alt={m.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className={`truncate text-sm font-medium ${isSelected ? "text-sky-300" : "text-zinc-100"}`}>
              {m.title}
            </p>
            <p className="truncate font-mono text-[11px] text-zinc-500">
              {m.artist}
              {m.duration > 0 ? ` · ${formatDuration(m.duration)}` : ""}
            </p>
          </div>
          {isSelected && <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500 text-zinc-950">
            <Check className="h-3.5 w-3.5 stroke-[3]" />
          </span>}
        </button>;
								});
							})()}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-zinc-800 px-5 py-3">
        {ambientAudioConfig.trackId ? <button type="button" onClick={() => onUpdateAmbientAudioConfig({
									...ambientAudioConfig,
									enabled: false,
									trackId: null
								})} className="min-h-[40px] rounded-xl px-3 text-xs font-medium text-red-400 hover:bg-red-950/40">Clear Song</button> : <span />}
        <button type="button" onClick={() => setShowAmbienceModal(false)} className="min-h-[40px] rounded-xl bg-sky-500 px-5 text-xs font-semibold text-zinc-950 hover:bg-sky-400">Done</button>
      </div>
    </div>
  </div>}
  <AudioSettingsModal open={showAudioSettings} initialSubView={audioSettingsSubView} settings={audioSettings} onUpdateSettings={(next) => onUpdateAudioSettings === null || onUpdateAudioSettings === undefined ? undefined : onUpdateAudioSettings(next)} onClose={() => setShowAudioSettings(false)} onShowToast={onShowToast} />
</div>;
};
