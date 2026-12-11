import { ArtworkEditorModal } from "./components/ArtworkEditorModal";
import { AudioWorkspace } from "./components/AudioWorkspace";
import { BackupRestoreModal } from "./components/BackupRestoreModal";
import { FilesWorkspace } from "./components/FilesWorkspace";
import { GestureLockModal } from "./components/GestureLockModal";
import { GestureSecurityModal } from "./components/GestureSecurityModal";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { PdfReaderModal } from "./components/PdfReaderModal";
import { PdfWorkspace } from "./components/PdfWorkspace";
import { PermissionsSheet } from "./components/PermissionsSheet";
import { SteadyScrubber } from "./components/SteadyScrubber";
import { WallpaperLayer } from "./components/WallpaperLayer";
import { WallpaperStudio } from "./components/WallpaperStudio";
import { useDeviceDimension } from "./hooks/useDeviceDimension";
import { extractWallpaperPalette } from "./lib/artworkPalette";
import { loadAudioEngineSettings, resumeAudioDspIfAttached, saveAudioEngineSettings, syncAudioDsp } from "./lib/audioDsp";
import { categorizeFile, createSubfolderInHandle, deleteEntryFromHandle, fallbackRecordsToEntries, fileListToEntriesAsync, findFolderCoverEntry, formatDuration, getExtension, materializeFileBlob, observeDirectoryHandle, probeAudioDuration, queryDirectoryPermissionState, renameEntryInHandle, resolveEntryFile, scanDirectoryHandle, verifyDirectoryPermission, writeBytesToFileHandle, writeUploadedFilesToDirectory } from "./lib/fileSystem";
import { DEFAULT_GESTURE_LOCK_SETTINGS, hashGesturePattern, isEntryInLockedFolder, normalizeFolderPath } from "./lib/gestureSecurity";
import { buildUpdatedAudioFileBuffer, parseAudioFileTags, prepareCoverBytesForEmbedding } from "./lib/id3";
import { blobToLockScreenDataUrl, clearAndroidMediaNotification, configureNativeMediaController, getActiveMediaSessionOwner, getCachedLockScreenArtworkDataUrl, getNativeSystemVolume, setNativeAudioFocusConfig, setNativeFloatingOverlay, subscribeMediaSessionOwner, subscribeNativeMediaActions, subscribeNativeScreenState, subscribeNativeSystemVolume, syncAndroidMediaNotification, updateAndroidMediaPosition } from "./lib/mediaNotification";
import { checkNativeStoragePermissions, createNativeFolder, dataUrlToBlob, deleteNativeFile, getNativeAudioMetadata, getNativeVideoMetadata, isNativeAndroidStorageAvailable, renameNativeFile, requestNativeOverlayPermission, requestNativeStorageAccess, requestVideoHardwareAcceleration, saveNativeDownloadFile, scanNativeInternalStorage, writeNativeAudioFilePreservingDate } from "./lib/nativeStorage";
import { DEFAULT_PDF_THEME, PDF_THEME_PRESETS, generatePdfThumbnail } from "./lib/pdfEngine";
import { compareFolderPaths, compareNatural } from "./lib/sorting";
import { DEFAULT_AMBIENT_AUDIO_CONFIG, DEFAULT_FOLDER_PREFERENCES, DEFAULT_PERMISSIONS, DEFAULT_WALLPAPER_CONFIG, clampWallpaperIntervalMinutes, clearAllUploadedLibraryData, deleteFallbackFile, deletePdfState, deletePlaylist, deleteTrackRecord, deleteUniverseImage, deleteWallpaper, exportLibraryBackup, importLibraryBackup, inspectLibraryBackup, loadActivePdfTheme, loadActiveVoiceReaderId, loadActiveVoiceReaderIdSync, loadAllTrackRecords, loadAmbientAudioConfig, loadCachedLibrarySnapshot, loadCustomVoiceReaders, loadCustomVoiceReadersSync, loadFallbackFiles, loadFolderPreferences, loadGestureLockSettings, loadLastBackupAtSync, loadPdfStates, loadPermissions, loadPlaylists, loadRootDirectoryHandle, loadSavedLinks, loadTtsServerUrl, loadUniverseImages, loadWallpaperConfig, loadWallpaperFolders, loadWallpapers, normalizeFolderPrefPath, requestPersistentStorage, saveActivePdfTheme, saveActiveVoiceReaderId, saveAmbientAudioConfig, saveCachedLibrarySnapshot, saveCustomVoiceReaders, saveFallbackFilesBatch, saveFolderPreferences, saveGestureLockSettings, savePdfState, savePermissions, savePlaylist, saveRootDirectoryHandle, saveSavedLinks, saveTrackRecord, saveTtsServerUrl, saveUniverseImage, saveWallpaper, saveWallpaperConfig, saveWallpaperFolders, trackMetadataFromRecord, updateFallbackFileData } from "./lib/storage";
import { getCachedUniversalAudio, isDirectJsDecodableExtension, prepareUniversalAudioPlayback, probeUniversalAudioMetaAndTags, shouldPreferUniversalAudioDecode, shouldPreferUniversalAudioDecodeAsync } from "./lib/universalAudioEngine";
import { extractVideoThumbnailAndMeta } from "./lib/videoThumbnail";
import { DEFAULT_AI_VOICE_READERS } from "./lib/voiceReaders";
import { FileCode2, FileText, FolderOpen, HardDrive, Lock, Maximize2, Monitor, Music, Pause, Play, Repeat, ShieldCheck, Shuffle, SkipBack, SkipForward, Smartphone, Volume2, Wallpaper } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ReactNode } from "react";
import type { AmbientAudioConfig, AudioEngineSettings, BackupCategory, BackupRestoreMode, FileEntry, FolderPreferences, GestureLockSettings, PdfDocState, PdfThemeId, PermissionsState, Playlist, PlaylistWallpaperRule, SavedLink, SmartPlaylistRule, TrackMetadata, TrackRecord, VoiceReaderProfile, WallpaperConfig, WallpaperFolder, WallpaperItem, WallpaperPalette, WorkspaceTab } from "./types";

interface GesturePromptState {
	open: boolean;
	mode: "unlock" | "setup" | "change" | "verify";
	title?: string;
	subtitle?: string;
	onVerified?: () => void;
	onPatternDone?: (pattern: number[]) => void;
}

export default function App() {
	const { layoutMode, setLayoutMode, dimension: deviceDimension, isPcDimension } = useDeviceDimension();
	const [workspace, setWorkspace] = useState<WorkspaceTab>(() => {
		try {
			const saved = localStorage.getItem("symphony_active_workspace_v1");
			if (saved === "audio" || saved === "pdf" || saved === "files" || saved === "wallpapers") return saved;
		} catch {}
		return "audio";
	});
	const [entries, setEntries] = useState<FileEntry[]>([]);
	const [folders, setFolders] = useState<string[]>([]);
	const [rootHandle, setRootHandle] = useState<FileSystemDirectoryHandle | null>(null);
	const [needsReconnect, setNeedsReconnect] = useState(false);
	const [syncing, setSyncing] = useState(false);
	const [libraryHydrating, setLibraryHydrating] = useState(true);
	const [permissions, setPermissions] = useState<PermissionsState>(DEFAULT_PERMISSIONS);
	const [permissionsOpen, setPermissionsOpen] = useState(false);
	const [folderPrefs, setFolderPrefs] = useState<FolderPreferences>(DEFAULT_FOLDER_PREFERENCES);
	const [backupModalState, setBackupModalState] = useState<{ open: boolean; tab: "backup" | "restore" }>({ open: false, tab: "backup" });
	const [lastBackupAt, setLastBackupAt] = useState<number>(() => loadLastBackupAtSync());
	const [restoreRevision, setRestoreRevision] = useState(0);
	const [trackRecords, setTrackRecords] = useState<Record<string, TrackRecord>>({});
	const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});
	const [playlists, setPlaylists] = useState<Playlist[]>([]);
	const playlistsHydratedRef = useRef(false);
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const currentObjectUrlRef = useRef<string | null>(null);
	const playSeqRef = useRef(0);
	const universalAudioAbortRef = useRef<AbortController | null>(null);
	const universalAudioAttemptedRef = useRef<Set<string>>(new Set());
	const universalAudioRequiredRef = useRef<Set<string>>(new Set());
	const [queueIds, setQueueIds] = useState<string[]>(() => {
		try {
			const raw = localStorage.getItem("symphony_queue_ids_v1");
			const parsed = raw ? JSON.parse(raw) : null;
			return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
		} catch {
			return [];
		}
	});
	const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
	const restoredTrackIdRef = useRef<string | null>((() => {
		try {
			return localStorage.getItem("symphony_last_track_id_v1");
		} catch {
			return null;
		}
	})());
	const [isPlaying, setIsPlaying] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const [shuffle, setShuffle] = useState(false);
	const [repeatMode, setRepeatMode] = useState<"off" | "all" | "one">("off");
	const [volume, setVolume] = useState(.95);
	const volumeRef = useRef(.95);
	volumeRef.current = volume;
	const [audiobookSpeed, setAudiobookSpeed] = useState(() => {
		try {
			const saved = parseFloat(localStorage.getItem("symphony_audiobook_speed_v1") || "1");
			return Number.isFinite(saved) && saved >= .5 && saved <= 3 ? saved : 1;
		} catch {
			return 1;
		}
	});
	const audiobookSpeedRef = useRef(1);
	audiobookSpeedRef.current = audiobookSpeed;
	const [autoAudiobookMinMinutes, setAutoAudiobookMinMinutes] = useState<number>(() => {
		try {
			const raw = localStorage.getItem("symphony_auto_audiobook_min_v1");
			if (raw === null) return 40;
			const parsed = parseInt(raw, 10);
			return Number.isFinite(parsed) && parsed >= 0 && parsed <= 300 ? parsed : 40;
		} catch {
			return 40;
		}
	});
	const autoAudiobookMinRef = useRef<number>(40);
	autoAudiobookMinRef.current = autoAudiobookMinMinutes;
	const shouldAutoMarkAudiobook = useCallback((durationSec: number, thresholdMinutes: number, existingIsAudiobook: boolean | undefined, ext: string): boolean => {
		if (existingIsAudiobook === false) return false;
		if (existingIsAudiobook === true) return true;
		const lowerExt = ext.toLowerCase();
		if (lowerExt === "m4b" || lowerExt === "aax") return true;
		return thresholdMinutes > 0 && durationSec >= thresholdMinutes * 60;
	}, []);
	const [audioSettings, setAudioSettings] = useState<AudioEngineSettings>(() => loadAudioEngineSettings());
	const audioSettingsRef = useRef<AudioEngineSettings>(audioSettings);
	audioSettingsRef.current = audioSettings;
	const nativeSystemMutedRef = useRef(false);
	const focusDuckRef = useRef(false);
	const pausedByMuteRef = useRef(false);
	const pausedByFocusRef = useRef(false);
	const fadeRafRef = useRef<number | null>(null);
	const fadingOutRef = useRef(false);
	const gaplessPreloadRef = useRef<{ trackId: string; srcUrl: string; isObjectUrl: boolean } | null>(null);
	const gaplessPreloadingIdRef = useRef<string | null>(null);
	const gaplessTriggeredIdRef = useRef<string | null>(null);
	const ambientAudioRef = useRef<HTMLAudioElement | null>(null);
	const ambientObjectUrlRef = useRef<string | null>(null);
	const ambientLoadedTrackIdRef = useRef<string | null>(null);
	const [ambientAudioConfig, setAmbientAudioConfig] = useState<AmbientAudioConfig>(() => loadAmbientAudioConfig());
	const ambientAudioConfigRef = useRef<AmbientAudioConfig>(DEFAULT_AMBIENT_AUDIO_CONFIG);
	ambientAudioConfigRef.current = ambientAudioConfig;
	const [isAmbientPlaying, setIsAmbientPlaying] = useState(false);
	const trackRecordsRef = useRef<Record<string, TrackRecord>>({});
	trackRecordsRef.current = trackRecords;
	const audioEntriesRef = useRef<FileEntry[]>([]);
	const pendingSeekRef = useRef<number | null>(null);
	const lastProgressSavedAtRef = useRef(0);
	const preservedOriginalDatesRef = useRef<Record<string, number>>({});
	const pendingNativeScanRef = useRef(false);
	const pendingOverlayRequestRef = useRef(false);
	const [nativeStorageConnected, setNativeStorageConnected] = useState(false);
	const [metaRescanTick, setMetaRescanTick] = useState(0);
	const [artworkEntry, setArtworkEntry] = useState<FileEntry | null>(null);
	const [assignImageEntry, setAssignImageEntry] = useState<FileEntry | null>(null);
	const [wallpapers, setWallpapers] = useState<WallpaperItem[]>([]);
	const [wallpaperFolders, setWallpaperFolders] = useState<WallpaperFolder[]>([]);
	const [wallpaperConfig, setWallpaperConfig] = useState<WallpaperConfig>(DEFAULT_WALLPAPER_CONFIG);
	const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
	const wallpapersRef = useRef<WallpaperItem[]>([]);
	wallpapersRef.current = wallpapers;
	const wallpaperFoldersRef = useRef<WallpaperFolder[]>([]);
	wallpaperFoldersRef.current = wallpaperFolders;
	const wallpaperConfigRef = useRef<WallpaperConfig>(DEFAULT_WALLPAPER_CONFIG);
	wallpaperConfigRef.current = wallpaperConfig;
	const activePlaylistIdRef = useRef<string | null>(null);
	activePlaylistIdRef.current = activePlaylistId;
	const [wallpaperPalette, setWallpaperPalette] = useState<WallpaperPalette | null>(null);
	const [pdfStates, setPdfStates] = useState<Record<string, PdfDocState>>({});
	const pdfStatesRef = useRef<Record<string, PdfDocState>>({});
	pdfStatesRef.current = pdfStates;
	const [activePdfTheme, setActivePdfTheme] = useState<PdfThemeId>(DEFAULT_PDF_THEME);
	const [universeImages, setUniverseImages] = useState<Partial<Record<PdfThemeId, string>>>({});
	const [generatingThemeId, setGeneratingThemeId] = useState<PdfThemeId | null>(null);
	const [aiError, setAiError] = useState<string | null>(null);
	const [openPdfEntry, setOpenPdfEntry] = useState<FileEntry | null>(null);
	const [savedLinks, setSavedLinks] = useState<SavedLink[]>([]);
	const [customVoiceReaders, setCustomVoiceReaders] = useState<VoiceReaderProfile[]>(() => loadCustomVoiceReadersSync());
	const customVoiceReadersRef = useRef<VoiceReaderProfile[]>(customVoiceReaders);
	customVoiceReadersRef.current = customVoiceReaders;
	const [activeVoiceReaderId, setActiveVoiceReaderId] = useState(() => loadActiveVoiceReaderIdSync());
	const [ttsServerUrl, setTtsServerUrl] = useState("");
	const [pdfSoundEnabled, setPdfSoundEnabled] = useState(() => {
		try {
			return localStorage.getItem("kurodeck_pdf_sound") !== "0";
		} catch {
			return true;
		}
	});
	const allVoiceReaders = useMemo(() => [...customVoiceReaders, ...DEFAULT_AI_VOICE_READERS], [customVoiceReaders]);
	const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
	const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
	const [gestureLockSettings, setGestureLockSettings] = useState<GestureLockSettings>(DEFAULT_GESTURE_LOCK_SETTINGS);
	const [gestureSecurityOpen, setGestureSecurityOpen] = useState(false);
	const [securityUnlockedUntil, setSecurityUnlockedUntil] = useState<number | null>(null);
	const [securityNowMs, setSecurityNowMs] = useState(() => Date.now());
	const [gesturePrompt, setGesturePrompt] = useState<GesturePromptState>({
		open: false,
		mode: "unlock"
	});
	const isGestureLockActive = Boolean(gestureLockSettings.enabled && gestureLockSettings.patternHash);
	const isSecurityUnlocked = !isGestureLockActive || securityUnlockedUntil !== null && securityUnlockedUntil > securityNowMs;
	const [reconciledDeletionsCount, setReconciledDeletionsCount] = useState(0);
	const [nativeObserverActive, setNativeObserverActive] = useState(false);
	const entriesRef = useRef<FileEntry[]>([]);
	entriesRef.current = entries;
	const currentTrackIdRef = useRef<string | null>(null);
	currentTrackIdRef.current = currentTrackId;
	const openPdfEntryRef = useRef<FileEntry | null>(null);
	openPdfEntryRef.current = openPdfEntry;
	const artworkEntryRef = useRef<FileEntry | null>(null);
	artworkEntryRef.current = artworkEntry;
	const assignImageEntryRef = useRef<FileEntry | null>(null);
	assignImageEntryRef.current = assignImageEntry;
	const lastScannedHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
	const syncInFlightRef = useRef(false);
	const [toast, setToast] = useState<string | null>(null);
	const showToast = useCallback((msg: string) => {
		setToast(msg);
		setTimeout(() => setToast((curr) => curr === msg ? null : curr), 2800);
	}, []);
	useEffect(() => {
		if (!sleepTimerEndsAt) {
			setSleepTimerRemainingSec(null);
			return;
		}
		const tick = () => {
			const diffSec = Math.ceil((sleepTimerEndsAt - Date.now()) / 1e3);
			if (diffSec <= 0) {
				setSleepTimerEndsAt(null);
				setSleepTimerRemainingSec(null);
				if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
				if (ambientAudioRef.current && !ambientAudioRef.current.paused) ambientAudioRef.current.pause();
				if (ambientAudioConfigRef.current.playMode === "always" && ambientAudioConfigRef.current.enabled) {
					const stopped = {
						...ambientAudioConfigRef.current,
						enabled: false
					};
					setAmbientAudioConfig(stopped);
					saveAmbientAudioConfig(stopped);
				}
				setIsPlaying(false);
				showToast("Sleep timer ended — playback paused");
				return;
			}
			setSleepTimerRemainingSec(diffSec);
		};
		tick();
		const interval = setInterval(tick, 1e3);
		return () => clearInterval(interval);
	}, [sleepTimerEndsAt, showToast]);
	const handleStartSleepTimer = useCallback((minutes: number) => {
		const safeMins = Math.max(1, Math.min(480, Math.round(minutes)));
		setSleepTimerEndsAt(Date.now() + safeMins * 60 * 1e3);
		setSleepTimerRemainingSec(safeMins * 60);
		showToast(`Sleep timer set for ${safeMins} min`);
	}, [showToast]);
	const handleExtendSleepTimer = useCallback((extraMinutes: number) => {
		setSleepTimerEndsAt((prev) => {
			return (prev && prev > Date.now() ? prev : Date.now()) + extraMinutes * 60 * 1e3;
		});
		showToast(`Added +${extraMinutes} min to sleep timer`);
	}, [showToast]);
	const handleCancelSleepTimer = useCallback(() => {
		setSleepTimerEndsAt(null);
		setSleepTimerRemainingSec(null);
		showToast("Sleep timer cancelled");
	}, [showToast]);
	useEffect(() => {
		if (!isGestureLockActive || securityUnlockedUntil === null) return;
		const interval = setInterval(() => {
			const now = Date.now();
			setSecurityNowMs(now);
			if (now >= securityUnlockedUntil) setSecurityUnlockedUntil(null);
		}, 5e3);
		return () => clearInterval(interval);
	}, [isGestureLockActive, securityUnlockedUntil]);
	useEffect(() => {
		if (!isGestureLockActive) return;
		const onVisChange = () => {
			if (document.visibilityState === "hidden" && gestureLockSettings.autoLockMinutes === 0) setSecurityUnlockedUntil(null);
		};
		document.addEventListener("visibilitychange", onVisChange);
		return () => document.removeEventListener("visibilitychange", onVisChange);
	}, [isGestureLockActive, gestureLockSettings.autoLockMinutes]);
	const markSecurityUnlocked = useCallback((minsOverride?: number) => {
		const mins = minsOverride !== undefined ? minsOverride : gestureLockSettings.autoLockMinutes;
		const durationMs = mins > 0 ? mins * 60 * 1e3 : 12e4;
		const now = Date.now();
		setSecurityNowMs(now);
		setSecurityUnlockedUntil(now + durationMs);
	}, [gestureLockSettings.autoLockMinutes]);
	const lockSecurityNow = useCallback(() => {
		const activePdf = openPdfEntryRef.current;
		if (activePdf) {
			const now = Date.now();
			setPdfStates((prev) => {
				const curr = prev[activePdf.id];
				if (!curr) return prev;
				const merged = {
					...curr,
					lastLeftAt: now
				};
				savePdfState(merged);
				return {
					...prev,
					[activePdf.id]: merged
				};
			});
		}
		setSecurityUnlockedUntil(null);
		setOpenPdfEntry(null);
		showToast("Gesture vault locked");
	}, [showToast]);
	const updateGestureSettings = useCallback((next: GestureLockSettings) => {
		setGestureLockSettings(next);
		saveGestureLockSettings(next);
	}, []);
	const requestSecurityUnlock = useCallback((title: string, subtitle: string, onVerified: () => void, mode: GesturePromptState["mode"] = "unlock") => {
		setGesturePrompt({
			open: true,
			mode,
			title,
			subtitle,
			onVerified
		});
	}, []);
	const openPatternSetupModal = useCallback((mode: "setup" | "change", afterSaved?: () => void) => {
		setGesturePrompt({
			open: true,
			mode,
			title: mode === "setup" ? "Create Finger Gesture" : "Change Finger Gesture",
			subtitle: "Draw a pattern connecting at least 4 dots",
			onPatternDone: async (pattern: number[]) => {
				const { hash, salt } = await hashGesturePattern(pattern);
				setGestureLockSettings((prev) => {
					const next = {
						...prev,
						enabled: true,
						patternHash: hash,
						patternSalt: salt,
						patternLength: pattern.length
					};
					saveGestureLockSettings(next);
					return next;
				});
				markSecurityUnlocked(Math.max(1, gestureLockSettings.autoLockMinutes));
				setGesturePrompt({
					open: false,
					mode: "unlock"
				});
				showToast("Finger gesture lock saved");
				afterSaved === null || afterSaved === undefined || afterSaved();
			}
		});
	}, [
		gestureLockSettings.autoLockMinutes,
		markSecurityUnlocked,
		showToast
	]);
	const handleOpenGestureSecurity = useCallback(() => {
		if (isGestureLockActive && !isSecurityUnlocked) {
			requestSecurityUnlock("Gesture Security Settings", "Draw your finger gesture to access security settings", () => setGestureSecurityOpen(true), "verify");
			return;
		}
		setGestureSecurityOpen(true);
	}, [
		isGestureLockActive,
		isSecurityUnlocked,
		requestSecurityUnlock
	]);
	const handleToggleEnableGestureLock = useCallback(() => {
		if (gestureLockSettings.enabled) {
			if (gestureLockSettings.patternHash) {
				setGestureSecurityOpen(false);
				requestSecurityUnlock("Disable Gesture Lock", "Draw your current finger gesture to turn off lock", () => {
					updateGestureSettings({
						...gestureLockSettings,
						enabled: false
					});
					setSecurityUnlockedUntil(null);
					setGestureSecurityOpen(true);
					showToast("Gesture lock disabled");
				}, "verify");
			} else updateGestureSettings({
				...gestureLockSettings,
				enabled: false
			});
			return;
		}
		if (!gestureLockSettings.patternHash) {
			setGestureSecurityOpen(false);
			openPatternSetupModal("setup", () => setGestureSecurityOpen(true));
			return;
		}
		updateGestureSettings({
			...gestureLockSettings,
			enabled: true
		});
		markSecurityUnlocked();
		showToast("Gesture lock enabled");
	}, [
		gestureLockSettings,
		markSecurityUnlocked,
		openPatternSetupModal,
		requestSecurityUnlock,
		showToast,
		updateGestureSettings
	]);
	const handleRequestChangePattern = useCallback(() => {
		if (gestureLockSettings.enabled && gestureLockSettings.patternHash && !isSecurityUnlocked) {
			setGestureSecurityOpen(false);
			requestSecurityUnlock("Verify Current Gesture", "Draw your current finger gesture first", () => openPatternSetupModal("change", () => setGestureSecurityOpen(true)), "verify");
			return;
		}
		setGestureSecurityOpen(false);
		openPatternSetupModal("change", () => setGestureSecurityOpen(true));
	}, [
		gestureLockSettings.enabled,
		gestureLockSettings.patternHash,
		isSecurityUnlocked,
		openPatternSetupModal,
		requestSecurityUnlock
	]);
	const handleToggleFolderLock = useCallback((rawFolderPath: string) => {
		const clean = normalizeFolderPath(rawFolderPath);
		if (!clean) return;
		const exists = gestureLockSettings.lockedFolderPaths.some((p) => normalizeFolderPath(p).toLowerCase() === clean.toLowerCase());
		if (exists && isGestureLockActive && !isSecurityUnlocked) {
			requestSecurityUnlock("Unlock Folder Protection", `Draw your finger gesture to unprotect "${clean}"`, () => {
				const nextPaths = gestureLockSettings.lockedFolderPaths.filter((p) => normalizeFolderPath(p).toLowerCase() !== clean.toLowerCase());
				updateGestureSettings({
					...gestureLockSettings,
					lockedFolderPaths: nextPaths
				});
				showToast(`Removed lock from "${clean}"`);
			}, "verify");
			return;
		}
		if (exists) {
			const nextPaths = gestureLockSettings.lockedFolderPaths.filter((p) => normalizeFolderPath(p).toLowerCase() !== clean.toLowerCase());
			updateGestureSettings({
				...gestureLockSettings,
				lockedFolderPaths: nextPaths
			});
			showToast(`Unprotected "${clean}"`);
		} else {
			const nextPaths = [...gestureLockSettings.lockedFolderPaths, clean];
			updateGestureSettings({
				...gestureLockSettings,
				lockSensitiveFolders: true,
				lockedFolderPaths: nextPaths
			});
			if (!gestureLockSettings.patternHash) openPatternSetupModal("setup");
			else showToast(`Marked "${clean}" as sensitive`);
		}
	}, [
		gestureLockSettings,
		isGestureLockActive,
		isSecurityUnlocked,
		openPatternSetupModal,
		requestSecurityUnlock,
		showToast,
		updateGestureSettings
	]);
	const openPdfImmediate = useCallback((entry: FileEntry) => {
		setPdfStates((prev) => {
			const curr = prev[entry.id] || {
				id: entry.id,
				starred: false,
				lastOpenedAt: Date.now(),
				addedAt: entry.lastModified || Date.now(),
				currentPage: 1,
				totalPages: 0,
				zoom: 1
			};
			const next = {
				...curr,
				addedAt: curr.addedAt || entry.lastModified || Date.now(),
				lastOpenedAt: Date.now()
			};
			savePdfState(next);
			return {
				...prev,
				[entry.id]: next
			};
		});
		setOpenPdfEntry(entry);
	}, []);
	const handleRequestOpenPdf = useCallback((entry: FileEntry) => {
		if (isGestureLockActive && !isSecurityUnlocked && (gestureLockSettings.lockPdfReader || gestureLockSettings.lockSensitiveFolders && isEntryInLockedFolder(entry.folderPath, gestureLockSettings))) {
			requestSecurityUnlock("PDF Reader Protected", `Draw your finger gesture to open "${entry.name.replace(/\.pdf$/i, "")}"`, () => openPdfImmediate(entry));
			return;
		}
		openPdfImmediate(entry);
	}, [
		gestureLockSettings,
		isGestureLockActive,
		isSecurityUnlocked,
		openPdfImmediate,
		requestSecurityUnlock
	]);
	const handleExportStandaloneHtml = useCallback(async () => {
		for (const endpoint of ["/api/download-html", "/fang-of-justice.html"]) try {
			const res = await fetch(endpoint);
			if (res.ok) {
				const htmlText = await res.text();
				if (htmlText.includes("<div id=\"root\">")) {
					const blob = new Blob([htmlText], { type: "text/html;charset=utf-8" });
					const url = URL.createObjectURL(blob);
					const a = document.createElement("a");
					a.href = url;
					a.download = "fang-of-justice.html";
					a.style.display = "none";
					document.body.appendChild(a);
					a.click();
					a.remove();
					setTimeout(() => URL.revokeObjectURL(url), 1e4);
					showToast("Downloading fang-of-justice.html");
					return;
				}
			}
		} catch {}
		showToast("Run \"npm run build:html\" to refresh standalone HTML bundle");
	}, [showToast]);
	const audioEntries = useMemo(() => entries.filter((e) => e.category === "audio"), [entries]);
	audioEntriesRef.current = audioEntries;
	const pdfEntries = useMemo(() => entries.filter((e) => e.category === "pdf"), [entries]);
	const imageEntries = useMemo(() => entries.filter((e) => e.category === "image"), [entries]);
	const videoEntries = useMemo(() => entries.filter((e) => e.category === "video"), [entries]);
	const subtitleEntries = useMemo(() => entries.filter((e) => [
		"srt",
		"vtt",
		"ass",
		"ssa"
	].includes(e.extension.toLowerCase())), [entries]);
	const lyricSidecarEntries = useMemo(() => entries.filter((e) => [
		"lrc",
		"txt"
	].includes(e.extension.toLowerCase())), [entries]);
	const trackMetaMap = useMemo(() => {
		const map: Record<string, TrackMetadata> = {};
		for (const entry of audioEntries) {
			const rec = trackRecords[entry.id];
			const baseTitle = entry.name.replace(/\.[^.]+$/, "");
			const meta = trackMetadataFromRecord(entry.id, baseTitle, rec, entry.lastModified);
			if (coverUrls[entry.id]) meta.coverUrl = coverUrls[entry.id];
			map[entry.id] = meta;
		}
		return map;
	}, [
		audioEntries,
		trackRecords,
		coverUrls
	]);
	const videoMetaMap = useMemo(() => {
		const map: Record<string, TrackMetadata> = {};
		for (const entry of videoEntries) {
			const rec = trackRecords[entry.id];
			const baseTitle = entry.name.replace(/\.[^.]+$/, "");
			const meta = trackMetadataFromRecord(entry.id, baseTitle, rec, entry.lastModified);
			if (coverUrls[entry.id]) meta.coverUrl = coverUrls[entry.id];
			map[entry.id] = meta;
		}
		return map;
	}, [
		videoEntries,
		trackRecords,
		coverUrls
	]);
	const resolveFolderWallpapers = useCallback((folderId: string | null | undefined, allWps: WallpaperItem[], folderList: WallpaperFolder[]): WallpaperItem[] => {
		if (!folderId || folderId === "all") return allWps;
		const folder = folderList.find((f) => f.id === folderId);
		if (!folder) return allWps;
		const wpMap = new Map(allWps.map((w) => [w.id, w]));
		return folder.wallpaperIds.map((id) => wpMap.get(id)).filter((w): w is WallpaperItem => Boolean(w));
	}, []);
	const pickNextWallpaperFromPool = useCallback((pool: WallpaperItem[], currentId: string | null, order: "sequential" | "shuffle"): WallpaperItem | null => {
		if (pool.length === 0) return null;
		if (pool.length === 1) return pool[0];
		if (order === "shuffle") {
			const others = pool.filter((w) => w.id !== currentId);
			return others[Math.floor(Math.random() * others.length)] || pool[0];
		}
		const idx = currentId ? pool.findIndex((w) => w.id === currentId) : -1;
		return pool[(idx + 1) % pool.length];
	}, []);
	const activeDriverPlaylistId = activePlaylistId || wallpaperConfig.selectedPlaylistId || null;
	const activePlaylistWallpaperRule = useMemo((): PlaylistWallpaperRule | null => {
		if (!activeDriverPlaylistId) return null;
		const rules = wallpaperConfig.playlistRules || [];
		return rules.find((r) => r.enabled && r.playlistId === activeDriverPlaylistId) || null;
	}, [activeDriverPlaylistId, wallpaperConfig.playlistRules]);
	const activeWallpaper = useMemo(() => wallpapers.find((w) => w.id === wallpaperConfig.activeWallpaperId) || null, [wallpapers, wallpaperConfig.activeWallpaperId]);
	const effectiveBackgroundWallpaper = useMemo((): WallpaperItem | null => {
		const src = wallpaperConfig.source || "wallpaper";
		if (src === "current-song" && currentTrackId) {
			const rec = trackRecords[currentTrackId];
			if (rec?.coverBlob) return {
				id: `song:${currentTrackId}`,
				name: rec.title || "Playing Song",
				mimeType: rec.coverBlob.type || "image/jpeg",
				isGif: rec.coverBlob.type === "image/gif",
				isVideo: false,
				size: rec.coverBlob.size,
				createdAt: 0,
				blob: rec.coverBlob
			};
		} else if (src === "pinned-song" && wallpaperConfig.songTrackId) {
			const rec = trackRecords[wallpaperConfig.songTrackId];
			if (rec?.coverBlob) return {
				id: `song:${wallpaperConfig.songTrackId}`,
				name: rec.title || "Song Background",
				mimeType: rec.coverBlob.type || "image/jpeg",
				isGif: rec.coverBlob.type === "image/gif",
				isVideo: false,
				size: rec.coverBlob.size,
				createdAt: 0,
				blob: rec.coverBlob
			};
		}
		return activeWallpaper;
	}, [
		wallpaperConfig.source,
		wallpaperConfig.songTrackId,
		currentTrackId,
		trackRecords,
		activeWallpaper
	]);
	useEffect(() => {
		let cancelled = false;
		if (!effectiveBackgroundWallpaper || wallpaperConfig.scope === "off") {
			setWallpaperPalette(null);
			return;
		}
		extractWallpaperPalette(effectiveBackgroundWallpaper).then((pal) => {
			if (!cancelled) setWallpaperPalette(pal);
		});
		return () => {
			cancelled = true;
		};
	}, [effectiveBackgroundWallpaper, wallpaperConfig.scope]);
	const coverUrlsRef = useRef<Record<string, string>>({});
	const coverBlobRefMap = useRef<Record<string, Blob>>({});
	useEffect(() => {
		const next: Record<string, string> = {};
		const nextBlobs: Record<string, Blob> = {};
		for (const [id, rec] of Object.entries(trackRecords)) if (rec.coverBlob) {
			if (coverUrlsRef.current[id] && coverBlobRefMap.current[id] === rec.coverBlob) next[id] = coverUrlsRef.current[id];
			else {
				if (coverUrlsRef.current[id]) URL.revokeObjectURL(coverUrlsRef.current[id]);
				next[id] = URL.createObjectURL(rec.coverBlob);
			}
			nextBlobs[id] = rec.coverBlob;
		}
		for (const [id, url] of Object.entries(coverUrlsRef.current)) if (!next[id]) URL.revokeObjectURL(url);
		coverUrlsRef.current = next;
		coverBlobRefMap.current = nextBlobs;
		setCoverUrls(next);
	}, [trackRecords]);
	useEffect(() => {
		try {
			localStorage.setItem("symphony_active_workspace_v1", workspace);
		} catch {}
	}, [workspace]);
	useEffect(() => {
		try {
			localStorage.setItem("symphony_queue_ids_v1", JSON.stringify(queueIds.slice(0, 500)));
		} catch {}
	}, [queueIds]);
	useEffect(() => {
		try {
			if (currentTrackId) localStorage.setItem("symphony_last_track_id_v1", currentTrackId);
			else localStorage.removeItem("symphony_last_track_id_v1");
		} catch {}
	}, [currentTrackId]);
	useEffect(() => {
		if (currentTrackId || !restoredTrackIdRef.current || audioEntries.length === 0) return;
		const targetId = restoredTrackIdRef.current;
		const match = audioEntries.find((e) => e.id === targetId);
		if (!match) return;
		restoredTrackIdRef.current = null;
		const applyRestoredSrc = (srcUrl: string) => {
			if (currentTrackIdRef.current) return;
			if (!audioRef.current) audioRef.current = new Audio();
			const audio = audioRef.current;
			const rec = trackRecordsRef.current[match.id];
			const knownDur = rec?.duration || 0;
			const isBook = Boolean(rec?.isAudiobook);
			const savedPos = isBook && !rec?.completed && (rec?.resumePositionSec || 0) > 2 ? (rec?.resumePositionSec || 0) : 0;
			pendingSeekRef.current = savedPos > 0 ? savedPos : null;
			audio.src = srcUrl;
			audio.volume = volume;
			audio.playbackRate = isBook ? audiobookSpeed : 1;
			setCurrentTrackId(match.id);
			setIsPlaying(false);
			if (knownDur > 0) setDuration(knownDur);
			if (savedPos > 0) setCurrentTime(savedPos);
		};
		if (shouldPreferUniversalAudioDecode(match)) {
			const cached = getCachedUniversalAudio(match);
			if (cached) {
				const url = URL.createObjectURL(cached.blob);
				if (currentObjectUrlRef.current) URL.revokeObjectURL(currentObjectUrlRef.current);
				currentObjectUrlRef.current = url;
				applyRestoredSrc(url);
				return;
			}
			if (!audioRef.current) audioRef.current = new Audio();
			const audio = audioRef.current;
			audio.pause();
			audio.removeAttribute("src");
			const rec = trackRecordsRef.current[match.id];
			const knownDur = rec?.duration || 0;
			const savedPos = Boolean(rec?.isAudiobook) && !rec?.completed && (rec?.resumePositionSec || 0) > 2 ? (rec?.resumePositionSec || 0) : 0;
			pendingSeekRef.current = savedPos > 0 ? savedPos : null;
			setCurrentTrackId(match.id);
			setIsPlaying(false);
			if (knownDur > 0) setDuration(knownDur);
			if (savedPos > 0) setCurrentTime(savedPos);
			return;
		}
		if (match.nativeUrl) {
			applyRestoredSrc(match.nativeUrl);
			return;
		}
		if (match.file) {
			const url = URL.createObjectURL(match.file);
			if (currentObjectUrlRef.current) URL.revokeObjectURL(currentObjectUrlRef.current);
			currentObjectUrlRef.current = url;
			applyRestoredSrc(url);
			return;
		}
		resolveEntryFile(match).then((file) => {
			if (!file || currentTrackIdRef.current) return;
			if (currentObjectUrlRef.current) URL.revokeObjectURL(currentObjectUrlRef.current);
			const url = URL.createObjectURL(file);
			currentObjectUrlRef.current = url;
			applyRestoredSrc(url);
		});
	}, [
		audioEntries,
		currentTrackId,
		volume,
		audiobookSpeed
	]);
	useEffect(() => {
		let cancelled = false;
		requestPersistentStorage();
		const safeLoad = <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => fn().catch(() => fallback);
		const mergeAndSortEntries = (primary: FileEntry[], fallbackEntries: FileEntry[]): FileEntry[] => {
			const combinedMap = new Map<string, FileEntry>();
			for (const e of primary) combinedMap.set(e.id, e);
			for (const e of fallbackEntries) if (!combinedMap.has(e.id)) combinedMap.set(e.id, e);
			return Array.from(combinedMap.values()).sort((a, b) => {
				const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
				if (fCmp !== 0) return fCmp;
				return compareNatural(a.name, b.name);
			});
		};
		(async () => {
			try {
				if (typeof localStorage !== "undefined" && !localStorage.getItem("symphony_uploaded_media_purged_20261207")) {
					await safeLoad(clearAllUploadedLibraryData, undefined);
					try {
						localStorage.setItem("symphony_uploaded_media_purged_20261207", "1");
					} catch {
						// Ignore storage write failure
					}
				}
				const recordsPromise = safeLoad(loadAllTrackRecords, {});
				const wallpapersPromise = safeLoad(loadWallpapers, []);
				const wpFoldersPromise = safeLoad(loadWallpaperFolders, []);
				const pdfStatesPromise = safeLoad(loadPdfStates, {});
				const uniImgsPromise = safeLoad(loadUniverseImages, {});
				const fallbackFilesPromise = safeLoad(loadFallbackFiles, []);
				const [perms, pls, wpCfg, wpFolders, pdfTheme, links, customReaders, activeReaderId, savedHandle, cachedSnapshot, gestureCfg, savedTtsUrl, loadedFolderPrefs] = await Promise.all([
					safeLoad(loadPermissions, DEFAULT_PERMISSIONS),
					safeLoad(loadPlaylists, []),
					safeLoad(loadWallpaperConfig, DEFAULT_WALLPAPER_CONFIG),
					wpFoldersPromise,
					safeLoad(loadActivePdfTheme, DEFAULT_PDF_THEME),
					safeLoad(loadSavedLinks, []),
					safeLoad(loadCustomVoiceReaders, []),
					safeLoad(loadActiveVoiceReaderId, "builtin:kore-audiobook"),
					safeLoad(loadRootDirectoryHandle, null),
					safeLoad(loadCachedLibrarySnapshot, null),
					safeLoad(loadGestureLockSettings, DEFAULT_GESTURE_LOCK_SETTINGS),
					safeLoad(loadTtsServerUrl, ""),
					safeLoad(loadFolderPreferences, DEFAULT_FOLDER_PREFERENCES)
				]);
				if (cancelled) return;
				setPermissions(perms);
				playlistsHydratedRef.current = true;
				setPlaylists(pls);
				setWallpaperFolders(wpFolders);
				setWallpaperConfig(wpCfg);
				setActivePdfTheme(pdfTheme);
				setSavedLinks(links);
				if (customReaders.length > 0) {
					const current = customVoiceReadersRef.current;
					const seen = new Set(current.map((r) => r.id));
					const merged = [...current, ...customReaders.filter((r) => !seen.has(r.id))];
					customVoiceReadersRef.current = merged;
					setCustomVoiceReaders(merged);
					saveCustomVoiceReaders(merged);
				}
				setActiveVoiceReaderId(activeReaderId);
				setGestureLockSettings(gestureCfg);
				setTtsServerUrl(savedTtsUrl);
				setFolderPrefs(loadedFolderPrefs);
				const cachedEntries = (cachedSnapshot === null || cachedSnapshot === undefined ? undefined : cachedSnapshot.entries) || [];
				const cachedFolders = (cachedSnapshot === null || cachedSnapshot === undefined ? undefined : cachedSnapshot.folders) || [];
				if (cachedEntries.length > 0) {
					const instantEntries = mergeAndSortEntries(cachedEntries, []);
					const instantFolders = Array.from(new Set(cachedFolders)).sort(compareFolderPaths);
					setEntries(instantEntries);
					setFolders(instantFolders);
					if ((cachedSnapshot === null || cachedSnapshot === undefined ? undefined : cachedSnapshot.source) === "native") setNativeStorageConnected(true);
					setLibraryHydrating(false);
				}
				const [records, wps, pdfs, uniImgs, fallbackFiles] = await Promise.all([
					recordsPromise,
					wallpapersPromise,
					pdfStatesPromise,
					uniImgsPromise,
					fallbackFilesPromise
				]);
				if (cancelled) return;
				trackRecordsRef.current = records;
				setTrackRecords(records);
				setWallpapers(wps);
				setPdfStates(pdfs);
				setUniverseImages(uniImgs);
				const fallbackConverted = fallbackFiles.length > 0 ? fallbackRecordsToEntries(fallbackFiles) : null;
				const fallbackEntryList = (fallbackConverted === null || fallbackConverted === undefined ? undefined : fallbackConverted.entries) || [];
				const fallbackFolderList = (fallbackConverted === null || fallbackConverted === undefined ? undefined : fallbackConverted.folders) || [];
				if (fallbackEntryList.length > 0) {
					const combined = mergeAndSortEntries(cachedEntries, fallbackEntryList);
					const combinedFolders = Array.from(/* @__PURE__ */ new Set([...cachedFolders, ...fallbackFolderList])).sort(compareFolderPaths);
					setEntries((prev) => {
						return prev.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") === combined.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") ? prev : combined;
					});
					setFolders(combinedFolders);
					setLibraryHydrating(false);
				}
				let hydratedFromFs = false;
				if (isNativeAndroidStorageAvailable()) {
					const permStatus = await checkNativeStoragePermissions();
					if (cancelled) return;
					const effectiveOverlay = Boolean(perms.displayOverOtherApps && permStatus.overlayGranted);
					if (permStatus.allFilesGranted !== perms.allFilesAccess || permStatus.granted !== perms.musicAndAudio || effectiveOverlay !== perms.displayOverOtherApps) {
						const syncedPerms = {
							...perms,
							musicAndAudio: permStatus.granted || perms.musicAndAudio,
							allFilesAccess: permStatus.allFilesGranted || perms.allFilesAccess,
							displayOverOtherApps: effectiveOverlay
						};
						setPermissions(syncedPerms);
						savePermissions(syncedPerms);
					}
					setNativeFloatingOverlay(effectiveOverlay);
					if (permStatus.granted || permStatus.allFilesGranted) {
						setNativeStorageConnected(true);
						if (cachedEntries.length > 0) {
							await new Promise((r) => setTimeout(r, 1400));
							if (cancelled) return;
						}
						const nativeScan = await scanNativeInternalStorage({ includeVideos: true });
						if (!cancelled && nativeScan) {
							const combined = mergeAndSortEntries(nativeScan.entries, fallbackEntryList);
							const combinedFolders = Array.from(/* @__PURE__ */ new Set([...nativeScan.folders, ...fallbackFolderList])).sort(compareFolderPaths);
							const nextSig = combined.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|");
							const nextFolderSig = combinedFolders.join("|");
							let changed = false;
							setEntries((prev) => {
								if (prev.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") === nextSig) return prev;
								changed = true;
								return combined;
							});
							setFolders((prev) => prev.join("|") === nextFolderSig ? prev : combinedFolders);
							hydratedFromFs = true;
							if (changed || cachedEntries.length === 0) saveCachedLibrarySnapshot(nativeScan.entries, nativeScan.folders, "native", nativeScan.rootName);
						}
					}
				}
				if (!hydratedFromFs && savedHandle) {
					setRootHandle(savedHandle);
					try {
						if ((await queryDirectoryPermissionState(savedHandle, "readwrite") === "granted" ? "granted" : await queryDirectoryPermissionState(savedHandle, "read")) === "granted") {
							const scanned = await scanDirectoryHandle(savedHandle);
							if (!cancelled) {
								const combined = mergeAndSortEntries(scanned.entries, fallbackEntryList);
								const combinedFolders = Array.from(/* @__PURE__ */ new Set([...scanned.folders, ...fallbackFolderList])).sort(compareFolderPaths);
								setEntries((prev) => {
									return prev.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") === combined.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") ? prev : combined;
								});
								setFolders(combinedFolders);
								setNeedsReconnect(false);
								saveCachedLibrarySnapshot(scanned.entries, scanned.folders, "fs", savedHandle.name);
							}
						} else setNeedsReconnect(true);
					} catch {
						setNeedsReconnect(true);
					}
				}
			} finally {
				if (!cancelled) setLibraryHydrating(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);
	const scannedMetaIdsRef = useRef<Set<string>>(new Set());
	useEffect(() => {
		let cancelled = false;
		const unparsedAudio = audioEntries.filter((e) => {
			if (scannedMetaIdsRef.current.has(e.id)) return false;
			const rec = trackRecordsRef.current[e.id];
			if (!rec) return true;
			if ((rec.metaParserVersion ?? 0) < 4) return true;
			if (metaRescanTick > 0 && (!rec.duration || rec.duration <= 0 || !rec.hasCustomCover && !rec.coverBlob)) return true;
			return false;
		});
		const unparsedVideos = videoEntries.filter((e) => {
			if (scannedMetaIdsRef.current.has(e.id)) return false;
			const rec = trackRecordsRef.current[e.id];
			if (!rec) return true;
			if (!rec.coverBlob && !rec.hasCustomCover) return true;
			if (!rec.duration || rec.duration <= 0) return true;
			if (!rec.videoWidth || !rec.videoHeight) return true;
			return false;
		});
		const unparsedPdfs = pdfEntries.filter((e) => !scannedMetaIdsRef.current.has(e.id) && !pdfStatesRef.current[e.id]?.thumbnailUrl);
		if (unparsedAudio.length === 0 && unparsedVideos.length === 0 && unparsedPdfs.length === 0) return;
		const imagesByFolder = new Map<string, FileEntry[]>();
		for (const img of imageEntries) {
			const arr = imagesByFolder.get(img.folderPath) || [];
			arr.push(img);
			imagesByFolder.set(img.folderPath, arr);
		}
		(async () => {
			await new Promise((r) => setTimeout(r, 350));
			if (cancelled) return;
			const BATCH_SIZE = 3;
			const useNativeRetriever = isNativeAndroidStorageAvailable();
			for (let i = 0; i < unparsedVideos.length; i += 1) {
				if (cancelled) return;
				const vBatch = unparsedVideos.slice(i, i + 1);
				const vBatchUpdates: Record<string, TrackRecord> = {};
				await Promise.all(vBatch.map(async (vidEntry) => {
					if (cancelled) return;
					const existing = trackRecordsRef.current[vidEntry.id];
					let dur = (existing === null || existing === undefined ? undefined : existing.duration) || 0;
					let vw = (existing === null || existing === undefined ? undefined : existing.videoWidth) || 0;
					let vh = (existing === null || existing === undefined ? undefined : existing.videoHeight) || 0;
					let coverBlob = existing === null || existing === undefined ? undefined : existing.coverBlob;
					if (vidEntry.nativePath && useNativeRetriever) {
						const nativeVid = await getNativeVideoMetadata(vidEntry.nativePath);
						if (cancelled) return;
						if (nativeVid) {
							if (nativeVid.duration && nativeVid.duration > 0) dur = nativeVid.duration;
							if (nativeVid.videoWidth && nativeVid.videoWidth > 0) vw = nativeVid.videoWidth;
							if (nativeVid.videoHeight && nativeVid.videoHeight > 0) vh = nativeVid.videoHeight;
							if (!existing?.hasCustomCover && nativeVid.thumbnailDataUrl) coverBlob = await dataUrlToBlob(nativeVid.thumbnailDataUrl);
						}
					}
					if (cancelled) return;
					if (!coverBlob || dur <= 0 || vw <= 0 || vh <= 0) {
						const extracted = await extractVideoThumbnailAndMeta(vidEntry);
						if (cancelled) return;
						if (extracted) {
							if (extracted.duration > 0) dur = extracted.duration;
							if (extracted.videoWidth > 0) vw = extracted.videoWidth;
							if (extracted.videoHeight > 0) vh = extracted.videoHeight;
							if (!coverBlob && !(existing === null || existing === undefined ? undefined : existing.hasCustomCover) && extracted.coverBlob) coverBlob = extracted.coverBlob;
						}
					}
					if (cancelled) return;
					const updated = {
						...existing,
						id: vidEntry.id,
						title: (existing === null || existing === undefined ? undefined : existing.title) || vidEntry.name.replace(/\.[^.]+$/, ""),
						artist: (existing === null || existing === undefined ? undefined : existing.artist) || "",
						album: (existing === null || existing === undefined ? undefined : existing.album) || vidEntry.folderPath.split("/").pop() || "",
						duration: dur,
						videoWidth: vw > 0 ? vw : existing === null || existing === undefined ? undefined : existing.videoWidth,
						videoHeight: vh > 0 ? vh : existing === null || existing === undefined ? undefined : existing.videoHeight,
						coverBlob: (existing === null || existing === undefined ? undefined : existing.hasCustomCover) ? existing.coverBlob : coverBlob,
						hasCustomCover: (existing === null || existing === undefined ? undefined : existing.hasCustomCover) || false,
						playCount: (existing === null || existing === undefined ? undefined : existing.playCount) || 0,
						lastPlayedAt: (existing === null || existing === undefined ? undefined : existing.lastPlayedAt) || 0,
						addedAt: (existing === null || existing === undefined ? undefined : existing.addedAt) || vidEntry.lastModified || Date.now(),
						originalFileDate: (existing === null || existing === undefined ? undefined : existing.originalFileDate) || vidEntry.lastModified || Date.now(),
						metaParserVersion: 4,
						isFavorite: (existing === null || existing === undefined ? undefined : existing.isFavorite) || false,
						resumePositionSec: (existing === null || existing === undefined ? undefined : existing.resumePositionSec) || 0,
						completed: (existing === null || existing === undefined ? undefined : existing.completed) || false,
						bookmarks: existing === null || existing === undefined ? undefined : existing.bookmarks
					};
					await saveTrackRecord(updated);
					if (!cancelled) {
						scannedMetaIdsRef.current.add(vidEntry.id);
						vBatchUpdates[vidEntry.id] = updated;
					}
				}));
				if (!cancelled && Object.keys(vBatchUpdates).length > 0) {
					trackRecordsRef.current = {
						...trackRecordsRef.current,
						...vBatchUpdates
					};
					setTrackRecords((prev) => ({
						...prev,
						...vBatchUpdates
					}));
				}
				await new Promise((r) => setTimeout(r, 20));
			}
			for (let i = 0; i < unparsedAudio.length; i += BATCH_SIZE) {
				if (cancelled) return;
				const batch = unparsedAudio.slice(i, i + BATCH_SIZE);
				const batchUpdates: Record<string, TrackRecord> = {};
				await Promise.all(batch.map(async (entry) => {
					if (cancelled) return;
					const existing = trackRecordsRef.current[entry.id];
					let parsedTitle: string | undefined;
					let parsedArtist: string | undefined;
					let parsedAlbum: string | undefined;
					let parsedGenre: string | undefined;
					let parsedYear: number | undefined;
					let parsedLyrics: string | undefined;
					let parsedCoverBlob: Blob | undefined;
					let probedDur = existing?.duration || 0;
					if (entry.nativePath && useNativeRetriever) {
						const nativeMeta = await getNativeAudioMetadata(entry.nativePath);
						if (cancelled) return;
						if (nativeMeta) {
							parsedTitle = nativeMeta.title;
							parsedArtist = nativeMeta.artist;
							parsedAlbum = nativeMeta.album;
							parsedGenre = nativeMeta.genre;
							parsedYear = nativeMeta.year;
							if (nativeMeta.duration && nativeMeta.duration > 0) probedDur = nativeMeta.duration;
							if (!existing?.hasCustomCover && nativeMeta.artworkDataUrl) parsedCoverBlob = await dataUrlToBlob(nativeMeta.artworkDataUrl);
						}
						if (shouldPreferUniversalAudioDecode(entry) && (probedDur <= 0 || !parsedTitle)) {
							const uniMeta = await probeUniversalAudioMetaAndTags(entry);
							if (cancelled) return;
							if (uniMeta) {
								if (uniMeta.duration > 0 && probedDur <= 0) probedDur = uniMeta.duration;
								if (!parsedTitle && uniMeta.title) parsedTitle = uniMeta.title;
								if (!parsedArtist && uniMeta.artist) parsedArtist = uniMeta.artist;
								if (!parsedAlbum && uniMeta.album) parsedAlbum = uniMeta.album;
								if (!parsedGenre && uniMeta.genre) parsedGenre = uniMeta.genre;
								if (parsedYear === undefined && uniMeta.year !== undefined) parsedYear = uniMeta.year;
							}
						}
					} else {
						const file = await resolveEntryFile(entry);
						if (!file || cancelled) return;
						const needDur = !existing?.duration || existing.duration <= 0;
						const [parsed, dur] = await Promise.all([parseAudioFileTags(file), needDur ? probeAudioDuration(file) : Promise.resolve(existing?.duration || 0)]);
						if (cancelled) return;
						parsedTitle = parsed.title;
						parsedArtist = parsed.artist;
						parsedAlbum = parsed.album;
						parsedGenre = parsed.genre;
						parsedYear = parsed.year;
						parsedLyrics = parsed.lyrics;
						parsedCoverBlob = parsed.coverBlob;
						if (dur > 0) probedDur = dur;
						if (shouldPreferUniversalAudioDecode(entry) && (probedDur <= 0 || !parsedTitle)) {
							const uniMeta = await probeUniversalAudioMetaAndTags(entry, file);
							if (cancelled) return;
							if (uniMeta) {
								if (uniMeta.duration > 0 && probedDur <= 0) probedDur = uniMeta.duration;
								if (!parsedTitle && uniMeta.title) parsedTitle = uniMeta.title;
								if (!parsedArtist && uniMeta.artist) parsedArtist = uniMeta.artist;
								if (!parsedAlbum && uniMeta.album) parsedAlbum = uniMeta.album;
								if (!parsedGenre && uniMeta.genre) parsedGenre = uniMeta.genre;
								if (parsedYear === undefined && uniMeta.year !== undefined) parsedYear = uniMeta.year;
							}
						}
					}
					if (cancelled) return;
					const finalDuration = probedDur > 0 ? probedDur : existing?.duration || 0;
					let coverBlob = existing?.hasCustomCover ? existing.coverBlob : parsedCoverBlob || existing?.coverBlob;
					if (!coverBlob && !existing?.hasCustomCover) {
						const folderCoverEntry = findFolderCoverEntry(imagesByFolder.get(entry.folderPath) || []);
						if (folderCoverEntry) {
							const imgFile = await resolveEntryFile(folderCoverEntry);
							if (imgFile) coverBlob = imgFile;
						}
					}
					if (cancelled) return;
					const preservedUploadDate = preservedOriginalDatesRef.current[entry.name];
					const originalFileDate = preservedUploadDate && preservedUploadDate > 0 ? preservedUploadDate : existing?.originalFileDate && existing.originalFileDate > 0 ? existing.originalFileDate : entry.lastModified > 0 ? entry.lastModified : existing?.addedAt || Date.now();
					const restoredAddedAt = preservedUploadDate && preservedUploadDate > 0 ? preservedUploadDate : existing?.originalFileDate && existing.originalFileDate > 0 ? existing.originalFileDate : entry.lastModified > 0 && (!existing?.addedAt || existing.addedAt > entry.lastModified + 5e3) ? entry.lastModified : existing?.addedAt || originalFileDate;
					const updated = {
						...existing,
						id: entry.id,
						title: (existing === null || existing === undefined ? undefined : existing.title) || parsedTitle || entry.name.replace(/\.[^.]+$/, ""),
						artist: (existing === null || existing === undefined ? undefined : existing.artist) && existing.artist !== "<unknown>" ? existing.artist : parsedArtist || "<unknown>",
						album: (existing === null || existing === undefined ? undefined : existing.album) || parsedAlbum || entry.folderPath.split("/").pop() || "",
						genre: (existing === null || existing === undefined ? undefined : existing.genre) ? existing.genre : parsedGenre || "",
						year: (existing === null || existing === undefined ? undefined : existing.year) ?? parsedYear,
						lyrics: (existing === null || existing === undefined ? undefined : existing.lyrics) || parsedLyrics,
						duration: finalDuration,
						coverBlob,
						hasCustomCover: (existing === null || existing === undefined ? undefined : existing.hasCustomCover) || false,
						playCount: (existing === null || existing === undefined ? undefined : existing.playCount) || 0,
						lastPlayedAt: (existing === null || existing === undefined ? undefined : existing.lastPlayedAt) || 0,
						addedAt: restoredAddedAt,
						originalFileDate,
						importedAt: (existing === null || existing === undefined ? undefined : existing.importedAt) ?? (existing ? existing.addedAt || entry.lastModified || Date.now() : Date.now()),
						metaParserVersion: 4,
						isFavorite: (existing === null || existing === undefined ? undefined : existing.isFavorite) || false,
						resumePositionSec: (existing === null || existing === undefined ? undefined : existing.resumePositionSec) || 0,
						completed: (existing === null || existing === undefined ? undefined : existing.completed) || false,
						bookmarks: existing === null || existing === undefined ? undefined : existing.bookmarks,
						isAudiobook: shouldAutoMarkAudiobook(finalDuration, autoAudiobookMinRef.current, existing === null || existing === undefined ? undefined : existing.isAudiobook, entry.extension) ? true : existing === null || existing === undefined ? undefined : existing.isAudiobook
					};
					await saveTrackRecord(updated);
					if (!cancelled) {
						scannedMetaIdsRef.current.add(entry.id);
						batchUpdates[entry.id] = updated;
					}
				}));
				if (!cancelled && Object.keys(batchUpdates).length > 0) {
					trackRecordsRef.current = {
						...trackRecordsRef.current,
						...batchUpdates
					};
					setTrackRecords((prev) => ({
						...prev,
						...batchUpdates
					}));
				}
				await new Promise((r) => setTimeout(r, 20));
			}
			for (const pdfEntry of unparsedPdfs) {
				if (cancelled) return;
				const file = await resolveEntryFile(pdfEntry);
				if (!file || cancelled) continue;
				const { thumbnailUrl, totalPages } = await generatePdfThumbnail(file);
				if (cancelled) return;
				scannedMetaIdsRef.current.add(pdfEntry.id);
				if (thumbnailUrl || totalPages > 0) {
					const prev = pdfStatesRef.current[pdfEntry.id];
					const nextState = {
						...prev,
						id: pdfEntry.id,
						starred: (prev === null || prev === undefined ? undefined : prev.starred) || false,
						lastOpenedAt: (prev === null || prev === undefined ? undefined : prev.lastOpenedAt) || 0,
						addedAt: (prev === null || prev === undefined ? undefined : prev.addedAt) || pdfEntry.lastModified || Date.now(),
						currentPage: (prev === null || prev === undefined ? undefined : prev.currentPage) || 1,
						totalPages: totalPages || (prev === null || prev === undefined ? undefined : prev.totalPages) || 0,
						zoom: (prev === null || prev === undefined ? undefined : prev.zoom) || 1,
						thumbnailUrl: thumbnailUrl || (prev === null || prev === undefined ? undefined : prev.thumbnailUrl)
					};
					await savePdfState(nextState);
					if (!cancelled) {
						pdfStatesRef.current = {
							...pdfStatesRef.current,
							[pdfEntry.id]: nextState
						};
						setPdfStates((p) => ({
							...p,
							[pdfEntry.id]: nextState
						}));
					}
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [
		audioEntries,
		videoEntries,
		pdfEntries,
		imageEntries,
		metaRescanTick
	]);
	const purgeDeletedIds = useCallback((deletedIds: string[]) => {
		if (deletedIds.length === 0) return;
		const deletedSet = new Set(deletedIds);
		for (const id of deletedIds) {
			scannedMetaIdsRef.current.delete(id);
			deleteFallbackFile(id);
			deleteTrackRecord(id);
			deletePdfState(id);
		}
		setQueueIds((prev) => prev.filter((id) => !deletedSet.has(id)));
		if (currentTrackIdRef.current && deletedSet.has(currentTrackIdRef.current)) {
			if (audioRef.current) {
				audioRef.current.pause();
				audioRef.current.removeAttribute("src");
				audioRef.current.load();
			}
			if (currentObjectUrlRef.current) {
				URL.revokeObjectURL(currentObjectUrlRef.current);
				currentObjectUrlRef.current = null;
			}
			setCurrentTrackId(null);
			setIsPlaying(false);
			setCurrentTime(0);
			setDuration(0);
		}
		if (ambientAudioConfigRef.current.trackId && deletedSet.has(ambientAudioConfigRef.current.trackId)) {
			if (ambientAudioRef.current) {
				ambientAudioRef.current.pause();
				ambientAudioRef.current.removeAttribute("src");
				ambientAudioRef.current.load();
			}
			if (ambientObjectUrlRef.current) {
				URL.revokeObjectURL(ambientObjectUrlRef.current);
				ambientObjectUrlRef.current = null;
			}
			ambientLoadedTrackIdRef.current = null;
			const cleared = {
				...ambientAudioConfigRef.current,
				enabled: false,
				trackId: null
			};
			setAmbientAudioConfig(cleared);
			saveAmbientAudioConfig(cleared);
			setIsAmbientPlaying(false);
		}
		if (openPdfEntryRef.current && deletedSet.has(openPdfEntryRef.current.id)) setOpenPdfEntry(null);
		if (artworkEntryRef.current && deletedSet.has(artworkEntryRef.current.id)) setArtworkEntry(null);
		if (assignImageEntryRef.current && deletedSet.has(assignImageEntryRef.current.id)) setAssignImageEntry(null);
		setTrackRecords((prev) => {
			let changed = false;
			const next = { ...prev };
			for (const id of deletedIds) if (id in next) {
				delete next[id];
				changed = true;
			}
			return changed ? next : prev;
		});
		setPdfStates((prev) => {
			let changed = false;
			const next = { ...prev };
			for (const id of deletedIds) if (id in next) {
				delete next[id];
				changed = true;
			}
			return changed ? next : prev;
		});
		setPlaylists((prev) => {
			let anyChanged = false;
			const next = prev.map((pl) => {
				if (pl.isSmart) return pl;
				const filtered = pl.trackIds.filter((id) => !deletedSet.has(id));
				if (filtered.length !== pl.trackIds.length) {
					anyChanged = true;
					const updated = {
						...pl,
						trackIds: filtered
					};
					savePlaylist(updated);
					return updated;
				}
				return pl;
			});
			return anyChanged ? next : prev;
		});
	}, []);
	useEffect(() => {
		if (!playlistsHydratedRef.current) return;
		const RECENTLY_ADDED_PLAYLIST_ID = "smart:recent-added-7d";
		const cutoff = Date.now() - 6048e5;
		const nextIds = audioEntries.filter((entry) => {
			var _trackRecords$entry$i;
			return !((_trackRecords$entry$i = trackRecords[entry.id]) === null || _trackRecords$entry$i === undefined ? undefined : _trackRecords$entry$i.isAudiobook);
		}).map((entry) => {
			const rec = trackRecords[entry.id];
			const importTs = (rec === null || rec === undefined ? undefined : rec.importedAt) ?? (rec === null || rec === undefined ? undefined : rec.addedAt) ?? entry.lastModified ?? 0;
			return {
				id: entry.id,
				importTs
			};
		}).filter((item) => item.importTs >= cutoff).sort((a, b) => b.importTs - a.importTs).map((item) => item.id);
		setPlaylists((prev) => {
			const existingIdx = prev.findIndex((p) => p.id === RECENTLY_ADDED_PLAYLIST_ID);
			if (existingIdx === -1 && nextIds.length === 0) return prev;
			if (existingIdx >= 0) {
				const existing = prev[existingIdx];
				if (existing.trackIds.length === nextIds.length && existing.trackIds.every((id, idx) => id === nextIds[idx]) && existing.name === "Recently Added") return prev;
				const updated: Playlist = {
					...existing,
					name: "Recently Added",
					trackIds: nextIds,
					isSmart: true,
					smartRule: {
						groupBy: "recent-added",
						value: "7d"
					}
				};
				const next = [...prev];
				next[existingIdx] = updated;
				savePlaylist(updated);
				return next;
			}
			const created: Playlist = {
				id: RECENTLY_ADDED_PLAYLIST_ID,
				name: "Recently Added",
				trackIds: nextIds,
				createdAt: Date.now(),
				isSmart: true,
				smartRule: {
					groupBy: "recent-added",
					value: "7d"
				}
			};
			savePlaylist(created);
			return [created, ...prev];
		});
	}, [audioEntries, trackRecords]);
	const syncLiveDirectory = useCallback(async (handleOverride?: FileSystemDirectoryHandle | null) => {
		const target = handleOverride || rootHandle;
		if (syncInFlightRef.current) return;
		if (!target && isNativeAndroidStorageAvailable() && nativeStorageConnected) {
			syncInFlightRef.current = true;
			setSyncing(true);
			try {
				const nativeScan = await scanNativeInternalStorage({ includeVideos: true });
				if (nativeScan) {
					const prevEntries = entriesRef.current;
					const localEntries = prevEntries.filter((e) => !e.id.startsWith("native:"));
					const prevNativeIds = new Set(prevEntries.filter((e) => e.id.startsWith("native:")).map((e) => e.id));
					const nextNativeIds = new Set(nativeScan.entries.map((e) => e.id));
					const removedIds = Array.from(prevNativeIds).filter((id) => !nextNativeIds.has(id));
					const merged = localEntries.length > 0 ? [...nativeScan.entries, ...localEntries] : nativeScan.entries;
					const localFolders = localEntries.map((e) => e.folderPath).filter(Boolean);
					setEntries(merged);
					setFolders(Array.from(/* @__PURE__ */ new Set([...nativeScan.folders, ...localFolders])).sort(compareFolderPaths));
					saveCachedLibrarySnapshot(nativeScan.entries, nativeScan.folders, "native", nativeScan.rootName);
					if (removedIds.length > 0) {
						purgeDeletedIds(removedIds);
						setReconciledDeletionsCount((c) => c + removedIds.length);
					}
				}
			} finally {
				syncInFlightRef.current = false;
				setSyncing(false);
			}
			return;
		}
		if (!target) return;
		syncInFlightRef.current = true;
		setSyncing(true);
		try {
			const scanned = await scanDirectoryHandle(target);
			const scannedEntries = scanned.entries;
			const isSameRoot = lastScannedHandleRef.current === target;
			lastScannedHandleRef.current = target;
			const prevEntries = entriesRef.current;
			const prevFsEntries = prevEntries.filter((e) => e.id.startsWith("fs:"));
			const prevFsIds = new Set(prevFsEntries.map((e) => e.id));
			const localEntries = prevEntries.filter((e) => !e.id.startsWith("fs:"));
			const nextIds = new Set(scannedEntries.map((e) => e.id));
			const removedFsEntries = isSameRoot ? prevFsEntries.filter((e) => !nextIds.has(e.id)) : [];
			const addedFsEntries = isSameRoot ? scannedEntries.filter((e) => !prevFsIds.has(e.id)) : [];
			const mergedEntries = localEntries.length > 0 ? [...scannedEntries, ...localEntries] : scannedEntries;
			const localFolders = localEntries.map((e) => e.folderPath).filter(Boolean);
			setEntries((prev) => {
				return prev.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") === mergedEntries.map((e) => `${e.id}:${e.size}:${e.lastModified}`).join("|") ? prev : mergedEntries;
			});
			setFolders(Array.from(/* @__PURE__ */ new Set([...scanned.folders, ...localFolders])).sort(compareFolderPaths));
			setNeedsReconnect(false);
			saveCachedLibrarySnapshot(scannedEntries, scanned.folders, "fs", target.name);
			if (addedFsEntries.length > 0) {
				const now = Date.now();
				const newAudio = addedFsEntries.filter((e) => e.category === "audio");
				const newPdfs = addedFsEntries.filter((e) => e.category === "pdf");
				if (newAudio.length > 0) setTrackRecords((prev) => {
					const next = { ...prev };
					for (const e of newAudio) if (!next[e.id]) {
						const fileDate = preservedOriginalDatesRef.current[e.name] || (e.lastModified > 0 ? e.lastModified : now);
						const rec = {
							id: e.id,
							title: e.name.replace(/\.[^.]+$/, ""),
							artist: "<unknown>",
							album: e.folderPath.split("/").pop() || "",
							genre: "",
							duration: 0,
							playCount: 0,
							lastPlayedAt: 0,
							addedAt: fileDate,
							originalFileDate: fileDate,
							isFavorite: false
						};
						next[e.id] = rec;
						saveTrackRecord(rec);
					}
					return next;
				});
				if (newPdfs.length > 0) setPdfStates((prev) => {
					const next = { ...prev };
					for (const e of newPdfs) if (!next[e.id]) {
						const st = {
							id: e.id,
							starred: false,
							lastOpenedAt: 0,
							addedAt: e.lastModified > 0 ? e.lastModified : now,
							currentPage: 1,
							totalPages: 0,
							zoom: 1
						};
						next[e.id] = st;
						savePdfState(st);
					}
					return next;
				});
			}
			if (removedFsEntries.length > 0) {
				purgeDeletedIds(removedFsEntries.map((e) => e.id));
				setReconciledDeletionsCount((c) => c + removedFsEntries.length);
				showToast(removedFsEntries.length === 1 ? `THE RECONING OF ALL THINGS: removed "${removedFsEntries[0].name}"` : `THE RECONING OF ALL THINGS: removed ${removedFsEntries.length} deleted files`);
			}
		} catch (err: unknown) {
			const name = (err as { name?: string } | null)?.name;
			if (name === "NotAllowedError" || name === "SecurityError") setNeedsReconnect(true);
		} finally {
			syncInFlightRef.current = false;
			setSyncing(false);
		}
	}, [
		rootHandle,
		nativeStorageConnected,
		purgeDeletedIds,
		showToast
	]);
	useEffect(() => {
		if (!rootHandle || needsReconnect || !permissions.realTimeSyncEnabled) {
			setNativeObserverActive(false);
			return;
		}
		const observer = observeDirectoryHandle(rootHandle, () => {
			syncLiveDirectory();
		});
		setNativeObserverActive(observer.active);
		const interval = setInterval(() => {
			syncLiveDirectory();
		}, 6e3);
		const onFocus = () => void syncLiveDirectory();
		const onVisibility = () => {
			if (document.visibilityState === "visible") syncLiveDirectory();
		};
		window.addEventListener("focus", onFocus);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			observer.disconnect();
			setNativeObserverActive(false);
			clearInterval(interval);
			window.removeEventListener("focus", onFocus);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [
		rootHandle,
		needsReconnect,
		permissions.realTimeSyncEnabled,
		syncLiveDirectory
	]);
	const handleScanPhoneSongs = useCallback(async (onFallbackFolderTrigger?: () => void) => {
		if (isNativeAndroidStorageAvailable()) {
			setSyncing(true);
			try {
				let permRes = await checkNativeStoragePermissions();
				if (!permRes.granted && !permRes.allFilesGranted) {
					pendingNativeScanRef.current = true;
					permRes = await requestNativeStorageAccess(true);
				}
				const nativeScan = await scanNativeInternalStorage({ includeVideos: true });
				if (nativeScan && (nativeScan.entries.length > 0 || permRes.granted || permRes.allFilesGranted)) {
					const localEntries = entriesRef.current.filter((e) => !e.id.startsWith("native:"));
					const combined = [...nativeScan.entries, ...localEntries].sort((a, b) => {
						const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
						if (fCmp !== 0) return fCmp;
						return compareNatural(a.name, b.name);
					});
					const combinedFolders = Array.from(/* @__PURE__ */ new Set([...nativeScan.folders, ...localEntries.map((e) => e.folderPath).filter(Boolean)])).sort(compareFolderPaths);
					setEntries(combined);
					setFolders(combinedFolders);
					setNativeStorageConnected(true);
					pendingNativeScanRef.current = false;
					saveCachedLibrarySnapshot(nativeScan.entries, nativeScan.folders, "native", nativeScan.rootName);
					setPermissions((prevPerms) => {
						const nextPerms = {
							...prevPerms,
							musicAndAudio: true,
							photosAndVideos: true,
							allFilesAccess: true,
							realTimeSyncEnabled: true,
							displayOverOtherApps: Boolean(prevPerms.displayOverOtherApps && permRes.overlayGranted)
						};
						savePermissions(nextPerms);
						return nextPerms;
					});
					const songCount = combined.filter((e) => e.category === "audio").length;
					const videoCount = combined.filter((e) => e.category === "video").length;
					const pdfCount = combined.filter((e) => e.category === "pdf").length;
					showToast(`Scanned ${songCount} songs, ${videoCount} videos, ${pdfCount} PDFs`);
					return;
				}
				showToast("Allow storage access on your phone — scanning automatically when you return");
			} finally {
				setSyncing(false);
			}
			return;
		}
		if (rootHandle) {
			if (await verifyDirectoryPermission(rootHandle, true)) {
				await syncLiveDirectory(rootHandle);
				const songCount = entriesRef.current.filter((e) => e.category === "audio").length;
				showToast(`Scanned ${songCount} song${songCount === 1 ? "" : "s"} in internal folder order`);
				return;
			}
		}
		if ("showDirectoryPicker" in window && window.showDirectoryPicker) try {
			const dirHandle = await window.showDirectoryPicker({
				id: "reckoning-all-things-root",
				mode: "readwrite",
				startIn: "music"
			});
			setRootHandle(dirHandle);
			await saveRootDirectoryHandle(dirHandle);
			setPermissions((prevPerms) => {
				const nextPerms = {
					...prevPerms,
					musicAndAudio: true,
					photosAndVideos: true,
					allFilesAccess: true,
					realTimeSyncEnabled: true
				};
				savePermissions(nextPerms);
				return nextPerms;
			});
			await syncLiveDirectory(dirHandle);
			const songCount = entriesRef.current.filter((e) => e.category === "audio").length;
			showToast(`Scanned "${dirHandle.name}": ${songCount} song${songCount === 1 ? "" : "s"} in folder order`);
			return;
		} catch (err: unknown) {
			if ((err as { name?: string } | null)?.name === "AbortError") return;
		}
		if (onFallbackFolderTrigger) onFallbackFolderTrigger();
		else setPermissionsOpen(true);
	}, [
		rootHandle,
		syncLiveDirectory,
		showToast
	]);
	useEffect(() => {
		if (!isNativeAndroidStorageAvailable()) return;
		const onResume = () => {
			if (document.visibilityState === "hidden") return;
			(async () => {
				const perm = await checkNativeStoragePermissions();
				const justGrantedOverlay = pendingOverlayRequestRef.current && perm.overlayGranted;
				if (justGrantedOverlay) pendingOverlayRequestRef.current = false;
				setPermissions((prevPerms) => {
					const nextOverlay = justGrantedOverlay ? true : Boolean(perm.overlayGranted && prevPerms.displayOverOtherApps);
					const nextAllFiles = perm.allFilesGranted || prevPerms.allFilesAccess;
					const nextMedia = perm.granted || prevPerms.musicAndAudio;
					const nextVideos = perm.granted || nextAllFiles || prevPerms.photosAndVideos;
					if (prevPerms.allFilesAccess === nextAllFiles && prevPerms.musicAndAudio === nextMedia && prevPerms.photosAndVideos === nextVideos && prevPerms.displayOverOtherApps === nextOverlay) return prevPerms;
					const updated = {
						...prevPerms,
						musicAndAudio: nextMedia,
						photosAndVideos: nextVideos,
						allFilesAccess: nextAllFiles,
						displayOverOtherApps: nextOverlay
					};
					savePermissions(updated);
					setNativeFloatingOverlay(updated.displayOverOtherApps);
					return updated;
				});
				if ((pendingNativeScanRef.current || nativeStorageConnected) && (perm.granted || perm.allFilesGranted)) {
					pendingNativeScanRef.current = false;
					const nativeScan = await scanNativeInternalStorage({ includeVideos: true });
					if (nativeScan) {
						const localEntries = entriesRef.current.filter((e) => !e.id.startsWith("native:"));
						const combined = [...nativeScan.entries, ...localEntries].sort((a, b) => {
							const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
							if (fCmp !== 0) return fCmp;
							return compareNatural(a.name, b.name);
						});
						const combinedFolders = Array.from(/* @__PURE__ */ new Set([...nativeScan.folders, ...localEntries.map((e) => e.folderPath).filter(Boolean)])).sort(compareFolderPaths);
						setEntries(combined);
						setFolders(combinedFolders);
						setNativeStorageConnected(true);
						saveCachedLibrarySnapshot(nativeScan.entries, nativeScan.folders, "native", nativeScan.rootName);
					}
				}
			})();
		};
		window.addEventListener("focus", onResume);
		document.addEventListener("visibilitychange", onResume);
		return () => {
			window.removeEventListener("focus", onResume);
			document.removeEventListener("visibilitychange", onResume);
		};
	}, [nativeStorageConnected]);
	const handleConnectLiveFolder = async (onFallbackFolderTrigger?: () => void) => {
		if (isNativeAndroidStorageAvailable()) {
			pendingNativeScanRef.current = true;
			const permRes = await requestNativeStorageAccess(true);
			const nativeScan = await scanNativeInternalStorage({ includeVideos: true });
			if (nativeScan && (nativeScan.entries.length > 0 || permRes.granted || permRes.allFilesGranted)) {
				pendingNativeScanRef.current = false;
				const localEntries = entriesRef.current.filter((e) => !e.id.startsWith("native:"));
				const combined = [...nativeScan.entries, ...localEntries].sort((a, b) => {
					const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
					if (fCmp !== 0) return fCmp;
					return compareNatural(a.name, b.name);
				});
				const combinedFolders = Array.from(new Set([...nativeScan.folders, ...localEntries.map((e) => e.folderPath).filter(Boolean)])).sort(compareFolderPaths);
				setEntries(combined);
				setFolders(combinedFolders);
				setNativeStorageConnected(true);
				saveCachedLibrarySnapshot(nativeScan.entries, nativeScan.folders, "native", nativeScan.rootName);
				const nextPerms = {
					...permissions,
					musicAndAudio: true,
					photosAndVideos: true,
					allFilesAccess: true,
					realTimeSyncEnabled: true
				};
				setPermissions(nextPerms);
				await savePermissions(nextPerms);
				setPermissionsOpen(false);
				showToast(`Connected Internal Storage (${nativeScan.entries.length} songs, videos & PDFs)`);
				return;
			}
			showToast("Allow storage permission in Android Settings, then return to auto-scan.");
			return;
		}
		if (!("showDirectoryPicker" in window) || !window.showDirectoryPicker) {
			if (onFallbackFolderTrigger) onFallbackFolderTrigger();
			else showToast("Use \"Select Phone Folder\" on this browser.");
			return;
		}
		try {
			const dirHandle = await window.showDirectoryPicker({
				id: "reckoning-all-things-root",
				mode: "readwrite"
			});
			setRootHandle(dirHandle);
			await saveRootDirectoryHandle(dirHandle);
			const nextPerms = {
				...permissions,
				musicAndAudio: true,
				photosAndVideos: true,
				allFilesAccess: true,
				realTimeSyncEnabled: true
			};
			setPermissions(nextPerms);
			await savePermissions(nextPerms);
			await syncLiveDirectory(dirHandle);
			setPermissionsOpen(false);
			showToast(`THE RECONING OF ALL THINGS active on "${dirHandle.name}"`);
		} catch (err: unknown) {
			if ((err as { name?: string } | null)?.name === "AbortError") return;
			if (onFallbackFolderTrigger) onFallbackFolderTrigger();
			else showToast("Use \"Select Phone Folder\" to grant storage access.");
		}
	};
	const handleReconnectSavedFolder = async () => {
		if (!rootHandle) return;
		if (await verifyDirectoryPermission(rootHandle, true)) {
			await syncLiveDirectory(rootHandle);
			showToast("Reconnected internal storage");
		}
	};
	const handleRescanOriginalArtAndDates = useCallback(() => {
		scannedMetaIdsRef.current.clear();
		setMetaRescanTick((t) => t + 1);
		showToast("Re-scanning all songs for original artwork & file dates...");
	}, [showToast]);
	const inspectAndLevelUploadedAudio = useCallback(async (uploadedEntries: FileEntry[], options?: { markAsAudiobook?: boolean }) => {
		const audioOnly = uploadedEntries.filter((e) => e.category === "audio");
		if (audioOnly.length === 0) return;
		const markAsAudiobook = Boolean(options === null || options === undefined ? undefined : options.markAsAudiobook);
		let addedAudiobookCount = 0;
		let autoAudiobookCount = 0;
		let lastAudiobookTitle = "";
		for (const entry of audioOnly) {
			const file = await resolveEntryFile(entry);
			if (!file) continue;
			const [parsed, dur] = await Promise.all([parseAudioFileTags(file), probeAudioDuration(file)]);
			const existing = trackRecordsRef.current[entry.id];
			const finalDur = dur > 0 ? dur : (existing === null || existing === undefined ? undefined : existing.duration) || 0;
			const title = (existing === null || existing === undefined ? undefined : existing.title) || parsed.title || entry.name.replace(/\.[^.]+$/, "");
			const fileDate = preservedOriginalDatesRef.current[entry.name] || (existing === null || existing === undefined ? undefined : existing.originalFileDate) || (entry.lastModified > 0 ? entry.lastModified : (existing === null || existing === undefined ? undefined : existing.addedAt) || Date.now());
			const autoClassified = !markAsAudiobook && existing?.isAudiobook !== true && shouldAutoMarkAudiobook(finalDur, autoAudiobookMinRef.current, existing === null || existing === undefined ? undefined : existing.isAudiobook, entry.extension);
			const nextIsAudiobook = markAsAudiobook || autoClassified || existing?.isAudiobook === true ? true : existing?.isAudiobook;
			const updated = {
				...existing,
				id: entry.id,
				title,
				artist: (existing === null || existing === undefined ? undefined : existing.artist) && existing.artist !== "<unknown>" ? existing.artist : parsed.artist || "<unknown>",
				album: (existing === null || existing === undefined ? undefined : existing.album) || parsed.album || entry.folderPath.split("/").pop() || "",
				genre: (existing === null || existing === undefined ? undefined : existing.genre) ? existing.genre : parsed.genre || "",
				year: (existing === null || existing === undefined ? undefined : existing.year) ?? parsed.year,
				duration: finalDur,
				coverBlob: (existing === null || existing === undefined ? undefined : existing.hasCustomCover) ? existing.coverBlob : parsed.coverBlob || (existing === null || existing === undefined ? undefined : existing.coverBlob),
				hasCustomCover: (existing === null || existing === undefined ? undefined : existing.hasCustomCover) || false,
				playCount: (existing === null || existing === undefined ? undefined : existing.playCount) || 0,
				lastPlayedAt: (existing === null || existing === undefined ? undefined : existing.lastPlayedAt) || 0,
				addedAt: fileDate,
				originalFileDate: fileDate,
				metaParserVersion: 4,
				isFavorite: (existing === null || existing === undefined ? undefined : existing.isFavorite) || false,
				resumePositionSec: (existing === null || existing === undefined ? undefined : existing.resumePositionSec) || 0,
				completed: (existing === null || existing === undefined ? undefined : existing.completed) || false,
				bookmarks: existing === null || existing === undefined ? undefined : existing.bookmarks,
				isAudiobook: nextIsAudiobook
			};
			await saveTrackRecord(updated);
			scannedMetaIdsRef.current.add(entry.id);
			trackRecordsRef.current = {
				...trackRecordsRef.current,
				[entry.id]: updated
			};
			setTrackRecords((prev) => ({
				...prev,
				[entry.id]: updated
			}));
			if (markAsAudiobook) {
				addedAudiobookCount += 1;
				lastAudiobookTitle = title;
			} else if (autoClassified) {
				autoAudiobookCount += 1;
				lastAudiobookTitle = title;
			}
		}
		if (markAsAudiobook) {
			if (addedAudiobookCount === 1) showToast(`Added "${lastAudiobookTitle}" to Audiobooks`);
			else if (addedAudiobookCount > 1) showToast(`Added ${addedAudiobookCount} files to Audiobooks`);
		} else if (autoAudiobookCount > 0) {
			const minLabel = autoAudiobookMinRef.current > 0 ? `${autoAudiobookMinRef.current}+ min` : "long audio";
			if (autoAudiobookCount === 1) showToast(`Moved "${lastAudiobookTitle}" (${minLabel}) to Audiobooks`);
			else showToast(`Moved ${autoAudiobookCount} uploads (${minLabel}) to Audiobooks`);
		}
	}, [showToast, shouldAutoMarkAudiobook]);
	const handlePickFallbackDirectory = async (files: FileList) => {
		requestPersistentStorage();
		const nonVideoFiles = Array.from(files).filter((f) => categorizeFile(f.name, f.type) !== "video");
		for (const f of nonVideoFiles) if (f.lastModified > 0) preservedOriginalDatesRef.current[f.name] = f.lastModified;
		const { entries: nextEntries, folders: nextFolders, fallbackRecords } = await fileListToEntriesAsync(nonVideoFiles);
		await saveFallbackFilesBatch(fallbackRecords);
		const scanNow = Date.now();
		const newScanRecs: Record<string, TrackRecord> = {};
		for (const e of nextEntries) if (e.category === "audio" && !trackRecordsRef.current[e.id]) {
			const origDate = e.lastModified > 0 ? e.lastModified : scanNow;
			const rec: TrackRecord = {
				id: e.id,
				title: e.name.replace(/\.[^.]+$/, ""),
				artist: "<unknown>",
				album: e.folderPath.split("/").pop() || "",
				genre: "",
				duration: 0,
				playCount: 0,
				lastPlayedAt: 0,
				addedAt: origDate,
				originalFileDate: origDate,
				importedAt: scanNow,
				isFavorite: false
			};
			saveTrackRecord(rec);
			newScanRecs[e.id] = rec;
		}
		if (Object.keys(newScanRecs).length > 0) {
			trackRecordsRef.current = {
				...trackRecordsRef.current,
				...newScanRecs
			};
			setTrackRecords((prev) => ({
				...prev,
				...newScanRecs
			}));
		}
		setEntries((prev) => {
			const map = new Map(prev.map((p) => [p.id, p]));
			for (const e of nextEntries) map.set(e.id, e);
			return Array.from(map.values()).sort((a, b) => {
				const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
				if (fCmp !== 0) return fCmp;
				return compareNatural(a.name, b.name);
			});
		});
		setFolders((prev) => Array.from(new Set([...prev, ...nextFolders])).sort(compareFolderPaths));
		const nextPerms = {
			...permissions,
			musicAndAudio: true,
			photosAndVideos: true,
			allFilesAccess: true,
			realTimeSyncEnabled: true
		};
		setPermissions(nextPerms);
		await savePermissions(nextPerms);
		setPermissionsOpen(false);
		const audioCount = nextEntries.filter((e) => e.category === "audio").length;
		showToast(audioCount > 0 ? `Added ${audioCount} song(s) across ${nextFolders.length || 1} folder(s) — saved permanently` : `Saved ${nextEntries.length} non-video files with original dates`);
		inspectAndLevelUploadedAudio(nextEntries);
	};
	const handlePickMultipleFiles = async (files: FileList, targetFolder?: string, options?: { allowVideos?: boolean; markAsAudiobook?: boolean }) => {
		requestPersistentStorage();
		const allowVideos = Boolean(options === null || options === undefined ? undefined : options.allowVideos);
		const markAsAudiobook = Boolean(options === null || options === undefined ? undefined : options.markAsAudiobook);
		const cleanTarget = targetFolder && targetFolder !== "Internal Storage" ? targetFolder : "";
		const filteredFiles = allowVideos ? Array.from(files) : Array.from(files).filter((f) => categorizeFile(f.name, f.type) !== "video");
		if (filteredFiles.length === 0) {
			showToast("Videos are not added automatically — add videos manually in the Videos tab");
			return;
		}
		for (const f of filteredFiles) if (f.lastModified > 0) preservedOriginalDatesRef.current[f.name] = f.lastModified;
		const { entries: nextEntries, folders: nextFolders, fallbackRecords } = await fileListToEntriesAsync(filteredFiles, cleanTarget);
		await saveFallbackFilesBatch(fallbackRecords);
		const now = Date.now();
		for (const e of nextEntries) {
			const originalDate = e.lastModified > 0 ? e.lastModified : now;
			if (e.category === "audio") {
				const existing = trackRecordsRef.current[e.id];
				if (!existing || markAsAudiobook && !existing.isAudiobook) {
					const rec = {
						...existing,
						id: e.id,
						title: (existing === null || existing === undefined ? undefined : existing.title) || e.name.replace(/\.[^.]+$/, ""),
						artist: (existing === null || existing === undefined ? undefined : existing.artist) || "<unknown>",
						album: (existing === null || existing === undefined ? undefined : existing.album) || e.folderPath.split("/").pop() || "",
						genre: (existing === null || existing === undefined ? undefined : existing.genre) || "",
						duration: (existing === null || existing === undefined ? undefined : existing.duration) || 0,
						playCount: (existing === null || existing === undefined ? undefined : existing.playCount) || 0,
						lastPlayedAt: (existing === null || existing === undefined ? undefined : existing.lastPlayedAt) || 0,
						addedAt: (existing === null || existing === undefined ? undefined : existing.addedAt) || originalDate,
						originalFileDate: (existing === null || existing === undefined ? undefined : existing.originalFileDate) || originalDate,
						importedAt: (existing === null || existing === undefined ? undefined : existing.importedAt) || now,
						isFavorite: (existing === null || existing === undefined ? undefined : existing.isFavorite) || false,
						isAudiobook: markAsAudiobook ? true : existing === null || existing === undefined ? undefined : existing.isAudiobook
					};
					saveTrackRecord(rec);
					trackRecordsRef.current = {
						...trackRecordsRef.current,
						[e.id]: rec
					};
					setTrackRecords((prev) => ({
						...prev,
						[e.id]: rec
					}));
				}
			} else if (e.category === "pdf" && !pdfStatesRef.current[e.id]) {
				const st = {
					id: e.id,
					starred: false,
					lastOpenedAt: 0,
					addedAt: originalDate,
					currentPage: 1,
					totalPages: 0,
					zoom: 1
				};
				savePdfState(st);
				setPdfStates((prev) => prev[e.id] ? prev : {
					...prev,
					[e.id]: st
				});
			}
		}
		setEntries((prev) => {
			const map = new Map(prev.map((p) => [p.id, p]));
			for (const e of nextEntries) map.set(e.id, e);
			return Array.from(map.values()).sort((a, b) => {
				const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
				if (fCmp !== 0) return fCmp;
				return compareNatural(a.name, b.name);
			});
		});
		setFolders((prev) => Array.from(/* @__PURE__ */ new Set([...prev, ...nextFolders])).sort(compareFolderPaths));
		const nextPerms = {
			...permissions,
			musicAndAudio: true,
			allFilesAccess: true
		};
		setPermissions(nextPerms);
		await savePermissions(nextPerms);
		setPermissionsOpen(false);
		showToast(markAsAudiobook ? `Added ${nextEntries.filter((e) => e.category === "audio").length} audiobook(s)` : cleanTarget ? `Saved ${nextEntries.length} file(s) inside "${cleanTarget}"` : `Saved ${nextEntries.length} file(s) keeping folders & dates`);
		inspectAndLevelUploadedAudio(nextEntries, { markAsAudiobook });
	};
	const handleTogglePermission = (key: keyof PermissionsState) => {
		const nextVal = !permissions[key];
		if (key === "allFilesAccess" && nextVal && isNativeAndroidStorageAvailable()) requestNativeStorageAccess(true);
		const next = {
			...permissions,
			[key]: nextVal
		};
		setPermissions(next);
		savePermissions(next);
	};
	const handleToggleDisplayOverOtherApps = async () => {
		if (isNativeAndroidStorageAvailable()) {
			if (!(await checkNativeStoragePermissions()).overlayGranted) {
				pendingOverlayRequestRef.current = true;
				await requestNativeOverlayPermission();
				showToast("Enable \"Display over other apps\" for Fang of Justice in Settings");
				return;
			}
		}
		const nextVal = !permissions.displayOverOtherApps;
		const next = {
			...permissions,
			displayOverOtherApps: nextVal
		};
		setPermissions(next);
		await savePermissions(next);
		await setNativeFloatingOverlay(nextVal);
		showToast(nextVal ? "Floating mini-player enabled over other apps" : "Floating mini-player disabled");
	};
	const handleClearAllUploadedData = async () => {
		if (audioRef.current) {
			audioRef.current.pause();
			audioRef.current.removeAttribute("src");
			audioRef.current.load();
		}
		if (currentObjectUrlRef.current) {
			URL.revokeObjectURL(currentObjectUrlRef.current);
			currentObjectUrlRef.current = null;
		}
		setIsPlaying(false);
		setCurrentTrackId(null);
		setCurrentTime(0);
		setDuration(0);
		setQueueIds([]);
		setEntries([]);
		setFolders([]);
		setTrackRecords({});
		trackRecordsRef.current = {};
		setPlaylists([]);
		setPdfStates({});
		setWallpapers([]);
		setRootHandle(null);
		setNativeStorageConnected(false);
		scannedMetaIdsRef.current.clear();
		clearAndroidMediaNotification();
		await clearAllUploadedLibraryData();
		showToast("Deleted all uploaded songs, videos, PDFs, and cached library data");
	};
	const handleTogglePinFolder = useCallback((rawPath: string) => {
		const norm = normalizeFolderPrefPath(rawPath);
		if (!norm) return;
		const folderLabel = norm.split("/").pop() || norm;
		setFolderPrefs((prev) => {
			const exists = prev.pinnedFolders.includes(norm);
			const next: FolderPreferences = {
				...prev,
				pinnedFolders: exists ? prev.pinnedFolders.filter((p) => p !== norm) : [norm, ...prev.pinnedFolders]
			};
			void saveFolderPreferences(next);
			showToast(exists ? `Unpinned "${folderLabel}"` : `Pinned "${folderLabel}" to top of Folders`);
			return next;
		});
	}, [showToast]);
	const handleToggleExcludeFolder = useCallback((rawPath: string) => {
		const norm = normalizeFolderPrefPath(rawPath);
		if (!norm) return;
		const folderLabel = norm.split("/").pop() || norm;
		setFolderPrefs((prev) => {
			const exists = prev.excludedFolders.includes(norm);
			const next: FolderPreferences = {
				...prev,
				excludedFolders: exists ? prev.excludedFolders.filter((p) => p !== norm) : [...prev.excludedFolders, norm]
			};
			void saveFolderPreferences(next);
			showToast(exists ? `Included "${folderLabel}" back in Songs` : `Excluded "${folderLabel}" from Songs tab`);
			return next;
		});
	}, [showToast]);
	const handleOpenBackupRestore = useCallback((tab: "backup" | "restore" = "backup") => {
		setBackupModalState({ open: true, tab });
	}, []);
	const backupLiveStats = useMemo(() => {
		const recs = Object.values(trackRecords);
		let playedTracks = 0;
		let totalPlays = 0;
		for (const r of recs) {
			const pc = r.playCount || 0;
			const lpa = r.lastPlayedAt || 0;
			if (pc > 0 || lpa > 0) playedTracks++;
			totalPlays += pc;
		}
		return {
			playedTracks,
			totalPlays,
			trackRecords: recs.length,
			foldersCount: folders.length,
			pinnedFolders: folderPrefs.pinnedFolders.length,
			excludedFolders: folderPrefs.excludedFolders.length,
			lockedFolders: gestureLockSettings.lockedFolderPaths.length,
			playlistsCount: playlists.length,
			queueCount: queueIds.length,
			pdfsCount: Object.keys(pdfStates).length,
			linksCount: savedLinks.length,
			wallpapersCount: wallpapers.length,
			lastBackupAt
		};
	}, [trackRecords, folders.length, folderPrefs, gestureLockSettings.lockedFolderPaths.length, playlists.length, queueIds.length, pdfStates, savedLinks.length, wallpapers.length, lastBackupAt]);
	const handleExportLibraryBackup = async (categories: BackupCategory[] = ["settings", "playStats", "folders", "playlists", "pdfAndVoice"]) => {
		try {
			const json = await exportLibraryBackup(categories, {
				entries: entriesRef.current,
				folders,
				queueIds,
				currentTrackId
			});
			setLastBackupAt(loadLastBackupAtSync() || Date.now());
			const fileName = `fang-of-justice-backup-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
			if (isNativeAndroidStorageAvailable()) {
				const res = await saveNativeDownloadFile(fileName, json, "application/json");
				if (res.saved) {
					showToast(`Backup saved to ${res.location || fileName}`);
					return;
				}
			}
			const blob = new Blob([json], { type: "application/json;charset=utf-8" });
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = fileName;
			a.style.display = "none";
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1e4);
			showToast(`Exported backup (${fileName})`);
		} catch {
			showToast("Could not export library backup");
		}
	};
	const handleInspectBackupFile = async (file: File) => {
		const rawText = await file.text();
		return inspectLibraryBackup(rawText);
	};
	const handleConfirmRestoreBackup = async (rawJson: string, categories: BackupCategory[], mode: BackupRestoreMode) => {
		try {
			const summary = await importLibraryBackup(rawJson, {
				categories,
				mode,
				currentEntries: entriesRef.current
			});
			const [perms, records, pls, wpCfg, wpFolders, wps, pdfs, pdfTheme, links, customReaders, activeReaderId, gestureCfg, savedTtsUrl, nextFolderPrefs] = await Promise.all([
				loadPermissions(),
				loadAllTrackRecords(),
				loadPlaylists(),
				loadWallpaperConfig(),
				loadWallpaperFolders(),
				loadWallpapers(),
				loadPdfStates(),
				loadActivePdfTheme(),
				loadSavedLinks(),
				loadCustomVoiceReaders(),
				loadActiveVoiceReaderId(),
				loadGestureLockSettings(),
				loadTtsServerUrl(),
				loadFolderPreferences()
			]);
			trackRecordsRef.current = records;
			setPermissions(perms);
			setTrackRecords(records);
			setPlaylists(pls);
			setWallpaperFolders(wpFolders);
			setWallpaperConfig(wpCfg);
			setWallpapers(wps);
			setPdfStates(pdfs);
			setActivePdfTheme(pdfTheme);
			setSavedLinks(links);
			setCustomVoiceReaders(customReaders);
			setActiveVoiceReaderId(activeReaderId);
			setGestureLockSettings(gestureCfg);
			setTtsServerUrl(savedTtsUrl);
			setFolderPrefs(nextFolderPrefs);
			if (categories.includes("settings")) {
				const nextAudio = loadAudioEngineSettings();
				setAudioSettings(nextAudio);
				syncAudioDsp(audioRef.current, nextAudio);
				setAmbientAudioConfig(loadAmbientAudioConfig());
				try {
					const abSpeed = parseFloat(localStorage.getItem("symphony_audiobook_speed_v1") || "1");
					if (Number.isFinite(abSpeed) && abSpeed >= .5 && abSpeed <= 3) setAudiobookSpeed(abSpeed);
					const autoMinRaw = localStorage.getItem("symphony_auto_audiobook_min_v1");
					if (autoMinRaw !== null) {
						const parsedMin = parseInt(autoMinRaw, 10);
						if (Number.isFinite(parsedMin) && parsedMin >= 0 && parsedMin <= 300) setAutoAudiobookMinMinutes(parsedMin);
					}
					setPdfSoundEnabled(localStorage.getItem("kurodeck_pdf_sound") !== "0");
					const savedLayout = localStorage.getItem("symphony_device_layout_mode_v1");
					if (savedLayout === "pc" || savedLayout === "android" || savedLayout === "auto") setLayoutMode(savedLayout);
				} catch {}
			}
			if (categories.includes("playlists")) {
				try {
					const qRaw = localStorage.getItem("symphony_queue_ids_v1");
					if (qRaw) {
						const parsedQ = JSON.parse(qRaw);
						if (Array.isArray(parsedQ)) setQueueIds(parsedQ.filter((x): x is string => typeof x === "string"));
					}
					const lastTid = localStorage.getItem("symphony_last_track_id_v1");
					if (lastTid && audioEntriesRef.current.some((e) => e.id === lastTid)) {
						setCurrentTrackId(lastTid);
					}
				} catch {}
			}
			setRestoreRevision((n) => n + 1);
			const parts: string[] = [];
			if (summary.tracksRestored > 0) parts.push(`${summary.tracksRestored} track stat(s)`);
			if (summary.playlistsRestored > 0) parts.push(`${summary.playlistsRestored} playlist(s)`);
			if (summary.foldersRestored > 0) parts.push(`${summary.foldersRestored} folder rule(s)`);
			if (summary.settingsRestored > 0) parts.push(`${summary.settingsRestored} setting(s)`);
			if (summary.pdfsRestored > 0) parts.push(`${summary.pdfsRestored} PDF state(s)`);
			if (summary.wallpapersRestored > 0) parts.push(`${summary.wallpapersRestored} wallpaper(s)`);
			showToast(parts.length > 0 ? `Restored ${parts.join(" · ")}` : "Backup applied cleanly");
		} catch (err) {
			showToast(err instanceof Error ? err.message : "Could not restore backup file");
			throw err;
		}
	};
	const persistAudiobookProgress = useCallback((trackId: string, posSec: number, durSec: number, forceCompleted = false) => {
		if (!trackId) return;
		const existing = trackRecordsRef.current[trackId];
		if (!(existing === null || existing === undefined ? undefined : existing.isAudiobook)) return;
		const knownDur = durSec > 0 ? durSec : (existing === null || existing === undefined ? undefined : existing.duration) || 0;
		const isNearEnd = forceCompleted || knownDur > 0 && posSec >= knownDur - 4;
		const nextResume = isNearEnd ? 0 : Math.max(0, Math.floor(posSec));
		const nextCompleted = isNearEnd ? true : false;
		const entry = audioEntriesRef.current.find((e) => e.id === trackId);
		const updated = {
			...existing,
			id: trackId,
			title: (existing === null || existing === undefined ? undefined : existing.title) || (entry === null || entry === undefined ? undefined : entry.name.replace(/\.[^.]+$/, "")) || "Audiobook",
			artist: (existing === null || existing === undefined ? undefined : existing.artist) || "<unknown>",
			album: (existing === null || existing === undefined ? undefined : existing.album) || (entry === null || entry === undefined ? undefined : entry.folderPath.split("/").pop()) || "",
			genre: (existing === null || existing === undefined ? undefined : existing.genre) || "",
			duration: knownDur,
			playCount: (existing === null || existing === undefined ? undefined : existing.playCount) || 0,
			lastPlayedAt: (existing === null || existing === undefined ? undefined : existing.lastPlayedAt) || Date.now(),
			addedAt: (existing === null || existing === undefined ? undefined : existing.addedAt) || (entry === null || entry === undefined ? undefined : entry.lastModified) || Date.now(),
			isFavorite: (existing === null || existing === undefined ? undefined : existing.isFavorite) || false,
			resumePositionSec: nextResume,
			completed: nextCompleted,
			bookmarks: existing === null || existing === undefined ? undefined : existing.bookmarks
		};
		trackRecordsRef.current = {
			...trackRecordsRef.current,
			[trackId]: updated
		};
		setTrackRecords((prev) => ({
			...prev,
			[trackId]: updated
		}));
		saveTrackRecord(updated);
	}, []);
	const fallbackUniversalDecodeTrack = useCallback(async (trackId: string) => {
		if (universalAudioAttemptedRef.current.has(trackId)) return;
		universalAudioAttemptedRef.current.add(trackId);
		const target = audioEntriesRef.current.find((e) => e.id === trackId);
		if (!target) return;
		const mySeq = ++playSeqRef.current;
		universalAudioAbortRef.current?.abort();
		const ac = new AbortController();
		universalAudioAbortRef.current = ac;
		const toastTimer = window.setTimeout(() => {
			if (playSeqRef.current === mySeq && !ac.signal.aborted) showToast("Decoding audio format...");
		}, 350);
		try {
			const decoded = await prepareUniversalAudioPlayback(target, { signal: ac.signal });
			window.clearTimeout(toastTimer);
			if (ac.signal.aborted || playSeqRef.current !== mySeq) return;
			if (!audioRef.current) audioRef.current = new Audio();
			const audio = audioRef.current;
			const blobUrl = URL.createObjectURL(decoded.blob);
			if (currentObjectUrlRef.current) URL.revokeObjectURL(currentObjectUrlRef.current);
			currentObjectUrlRef.current = blobUrl;
			const prev = trackRecordsRef.current[trackId];
			const isBook = Boolean(prev === null || prev === undefined ? undefined : prev.isAudiobook);
			audio.src = blobUrl;
			audio.volume = volumeRef.current;
			audio.playbackRate = isBook ? audiobookSpeedRef.current : audioSettingsRef.current.playbackSpeed;
			if ("preservesPitch" in audio) audio.preservesPitch = audioSettingsRef.current.preservePitch;
			resumeAudioDspIfAttached(audio);
			syncAudioDsp(audio, audioSettingsRef.current);
			setCurrentTrackId(trackId);
			if (decoded.durationSec > 0) setDuration(decoded.durationSec);
			await audio.play();
			if (playSeqRef.current !== mySeq) return;
			universalAudioRequiredRef.current.add(trackId);
			setIsPlaying(true);
			if (decoded.durationSec > 0 || decoded.title || decoded.artist || decoded.album || decoded.genre || decoded.year !== undefined) {
				const updated = {
					...prev,
					id: trackId,
					title: (prev === null || prev === undefined ? undefined : prev.title) || decoded.title || target.name.replace(/\.[^.]+$/, ""),
					artist: (prev === null || prev === undefined ? undefined : prev.artist) && prev.artist !== "<unknown>" ? prev.artist : decoded.artist || "<unknown>",
					album: (prev === null || prev === undefined ? undefined : prev.album) || decoded.album || target.folderPath.split("/").pop() || "",
					genre: (prev === null || prev === undefined ? undefined : prev.genre) || decoded.genre || "",
					year: (prev === null || prev === undefined ? undefined : prev.year) ?? decoded.year,
					duration: prev?.duration && prev.duration > 0 ? prev.duration : decoded.durationSec || 0,
					playCount: (prev === null || prev === undefined ? undefined : prev.playCount) || 1,
					lastPlayedAt: (prev === null || prev === undefined ? undefined : prev.lastPlayedAt) || Date.now(),
					addedAt: (prev === null || prev === undefined ? undefined : prev.addedAt) || target.lastModified || Date.now(),
					isFavorite: (prev === null || prev === undefined ? undefined : prev.isFavorite) || false
				};
				trackRecordsRef.current = {
					...trackRecordsRef.current,
					[trackId]: updated
				};
				setTrackRecords((r) => ({
					...r,
					[trackId]: updated
				}));
				saveTrackRecord(updated);
			}
		} catch (err) {
			window.clearTimeout(toastTimer);
			if (ac.signal.aborted || err instanceof DOMException && err.name === "AbortError") return;
			if (playSeqRef.current === mySeq) {
				setIsPlaying(false);
				showToast(err instanceof Error ? err.message : "Unable to play this audio format.");
			}
		}
	}, [showToast]);
	const cancelVolumeFade = useCallback(() => {
		if (fadeRafRef.current !== null) {
			cancelAnimationFrame(fadeRafRef.current);
			fadeRafRef.current = null;
		}
		fadingOutRef.current = false;
	}, []);
	const getTargetPlaybackVolume = useCallback(() => {
		const base = Math.min(1, Math.max(0, volumeRef.current));
		return focusDuckRef.current ? base * .25 : base;
	}, []);
	const isAudioEffectivelyMuted = useCallback(() => {
		return volumeRef.current <= .001 || nativeSystemMutedRef.current;
	}, []);
	const animateAudioVolume = useCallback((fromVol: number, toVol: number, durationMs: number, onComplete?: () => void) => {
		cancelVolumeFade();
		const audio = audioRef.current;
		if (!audio) {
			onComplete === null || onComplete === undefined || onComplete();
			return;
		}
		const clampedFrom = Math.min(1, Math.max(0, fromVol));
		const clampedTo = Math.min(1, Math.max(0, toVol));
		if (durationMs <= 30 || Math.abs(clampedFrom - clampedTo) < .005) {
			audio.volume = clampedTo;
			onComplete === null || onComplete === undefined || onComplete();
			return;
		}
		audio.volume = clampedFrom;
		const startTime = performance.now();
		const step = (now: number) => {
			const currentAudio = audioRef.current;
			if (!currentAudio) {
				fadeRafRef.current = null;
				fadingOutRef.current = false;
				return;
			}
			const elapsed = now - startTime;
			const progress = Math.min(1, Math.max(0, elapsed / durationMs));
			currentAudio.volume = clampedFrom + (clampedTo - clampedFrom) * progress;
			if (progress < 1) fadeRafRef.current = requestAnimationFrame(step);
			else {
				fadeRafRef.current = null;
				fadingOutRef.current = false;
				onComplete === null || onComplete === undefined || onComplete();
			}
		};
		fadeRafRef.current = requestAnimationFrame(step);
	}, [cancelVolumeFade]);
	const playAudioWithFade = useCallback(async (options?: { skipFadeIn?: boolean }) => {
		const audio = audioRef.current;
		if (!audio) return;
		if (audioSettingsRef.current.disallowPlayAtZeroVolume && isAudioEffectivelyMuted()) {
			showToast("Volume is 0 — raise volume to play");
			return;
		}
		pausedByMuteRef.current = false;
		pausedByFocusRef.current = false;
		const wasFadingOut = fadingOutRef.current;
		cancelVolumeFade();
		resumeAudioDspIfAttached(audio);
		syncAudioDsp(audio, audioSettingsRef.current);
		const targetVol = getTargetPlaybackVolume();
		const fadeInMs = (options === null || options === undefined ? undefined : options.skipFadeIn) || !audioSettingsRef.current.fadeInEnabled ? 0 : audioSettingsRef.current.fadeInMs;
		const startVol = wasFadingOut ? Math.min(targetVol, audio.volume) : fadeInMs > 0 && targetVol > 0 ? 0 : targetVol;
		audio.volume = startVol;
		await audio.play();
		if (fadeInMs > 0 && targetVol > startVol) animateAudioVolume(startVol, targetVol, fadeInMs);
		else audio.volume = targetVol;
	}, [
		animateAudioVolume,
		cancelVolumeFade,
		getTargetPlaybackVolume,
		isAudioEffectivelyMuted,
		showToast
	]);
	const pauseAudioWithFade = useCallback((options?: { immediate?: boolean }) => {
		const audio = audioRef.current;
		if (!audio || audio.paused) return;
		const fadeOutMs = (options === null || options === undefined ? undefined : options.immediate) || !audioSettingsRef.current.fadeOutEnabled ? 0 : audioSettingsRef.current.fadeOutMs;
		if (fadeOutMs <= 30 || audio.volume <= .01) {
			cancelVolumeFade();
			audio.pause();
			audio.volume = getTargetPlaybackVolume();
			return;
		}
		const startVol = audio.volume;
		animateAudioVolume(startVol, 0, fadeOutMs, () => {
			const currentAudio = audioRef.current;
			if (currentAudio && !currentAudio.paused) currentAudio.pause();
			if (currentAudio) currentAudio.volume = getTargetPlaybackVolume();
		});
		fadingOutRef.current = true;
	}, [
		animateAudioVolume,
		cancelVolumeFade,
		getTargetPlaybackVolume
	]);
	const handleUpdateAudioSettings = useCallback((next: AudioEngineSettings) => {
		audioSettingsRef.current = next;
		setAudioSettings(next);
		saveAudioEngineSettings(next);
		syncAudioDsp(audioRef.current, next);
		setNativeAudioFocusConfig(next.audioFocusLevel, Boolean(audioRef.current && !audioRef.current.paused));
	}, []);
	useEffect(() => {
		syncAudioDsp(audioRef.current, audioSettings);
		setNativeAudioFocusConfig(audioSettings.audioFocusLevel, isPlaying);
	}, [audioSettings, isPlaying]);
	useEffect(() => {
		return () => {
			cancelVolumeFade();
			const pre = gaplessPreloadRef.current;
			if (pre?.isObjectUrl) URL.revokeObjectURL(pre.srcUrl);
			gaplessPreloadRef.current = null;
		};
	}, [cancelVolumeFade]);
	useEffect(() => {
		if (!isNativeAndroidStorageAvailable()) return;
		let active = true;
		getNativeSystemVolume().then((info) => {
			if (active && info.available) nativeSystemMutedRef.current = info.isMuted;
		});
		const unsubscribe = subscribeNativeSystemVolume((info) => {
			if (!active) return;
			nativeSystemMutedRef.current = info.isMuted;
			const mutedNow = volumeRef.current <= .001 || info.isMuted;
			const audio = audioRef.current;
			if (mutedNow) {
				if (audioSettingsRef.current.pauseWhenMuted && audio && !audio.paused) {
					pausedByMuteRef.current = true;
					pauseAudioWithFade({ immediate: true });
				}
			} else if (audioSettingsRef.current.resumeWhenUnmuted && pausedByMuteRef.current) {
				if (audio && audio.paused && currentTrackIdRef.current) {
					pausedByMuteRef.current = false;
					playAudioWithFade();
				}
			}
		});
		return () => {
			active = false;
			unsubscribe();
		};
	}, [pauseAudioWithFade, playAudioWithFade]);
	const playTrackById = useCallback(async (trackId: string, queueListIds?: string[], options?: { restart?: boolean; startAtSec?: number; gaplessAdvance?: boolean; playlistId?: string | null; preservePlaylist?: boolean }) => {
		const target = audioEntries.find((e) => e.id === trackId);
		if (!target) return;
		if (audioSettingsRef.current.disallowPlayAtZeroVolume && isAudioEffectivelyMuted()) {
			showToast("Volume is 0 — raise volume to play");
			return;
		}
		if (options?.playlistId !== undefined) {
			const nextPlId = options.playlistId || null;
			setActivePlaylistId(nextPlId);
			if (nextPlId) {
				const matchedRule = (wallpaperConfigRef.current.playlistRules || []).find((r) => r.enabled && r.playlistId === nextPlId);
				if (matchedRule) {
					const pool = resolveFolderWallpapers(matchedRule.folderId, wallpapersRef.current, wallpaperFoldersRef.current);
					if (pool.length > 0) {
						const curCfg = wallpaperConfigRef.current;
						const alreadyInPool = curCfg.source === "wallpaper" && curCfg.activeWallpaperId && pool.some((w) => w.id === curCfg.activeWallpaperId);
						if (!alreadyInPool || curCfg.scope === "off") {
							const picked = matchedRule.order === "shuffle" ? pool[Math.floor(Math.random() * pool.length)] : pool[0];
							const nextCfg: WallpaperConfig = {
								...curCfg,
								source: "wallpaper",
								scope: curCfg.scope === "off" ? "audio" : curCfg.scope,
								activeWallpaperId: alreadyInPool && curCfg.activeWallpaperId ? curCfg.activeWallpaperId : picked.id,
								activeFolderId: matchedRule.folderId === "all" ? null : matchedRule.folderId,
								rotationLastChangedAt: Date.now(),
								playlistRules: (curCfg.playlistRules || []).map((r) => r.id === matchedRule.id ? { ...r, lastRotatedAt: Date.now() } : r)
							};
							setWallpaperConfig(nextCfg);
							saveWallpaperConfig(nextCfg);
						}
					}
				}
			}
		} else if (!options?.preservePlaylist) {
			setActivePlaylistId(null);
		}
		const mySeq = ++playSeqRef.current;
		universalAudioAbortRef.current?.abort();
		universalAudioAbortRef.current = null;
		gaplessTriggeredIdRef.current = null;
		pausedByMuteRef.current = false;
		pausedByFocusRef.current = false;
		if (currentTrackIdRef.current && audioRef.current) {
			const outgoingId = currentTrackIdRef.current;
			const outDur = Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : trackRecordsRef.current[outgoingId]?.duration || 0;
			persistAudiobookProgress(outgoingId, audioRef.current.currentTime || 0, outDur);
		}
		if (queueListIds && queueListIds.length > 0) setQueueIds(queueListIds);
		else if (!queueIds.includes(trackId)) setQueueIds((prev) => [...prev, trackId]);
		const ext = getExtension(target.name);
		universalAudioAttemptedRef.current.delete(trackId);
		const decoderChoice = audioSettingsRef.current.decoder;
		let needsUniversalFirst =
			decoderChoice === "ffmpeg"
				? true
				: decoderChoice === "system"
					? isDirectJsDecodableExtension(ext) || universalAudioRequiredRef.current.has(trackId)
					: universalAudioRequiredRef.current.has(trackId) || shouldPreferUniversalAudioDecode(target);
		if (!needsUniversalFirst && decoderChoice === "hybrid") {
			needsUniversalFirst = await shouldPreferUniversalAudioDecodeAsync(target);
			if (playSeqRef.current !== mySeq) return;
		}
		let srcUrl: string | null = null;
		let resolvedFileDirect: File | null = null;
		let universalDecoded: Awaited<ReturnType<typeof prepareUniversalAudioPlayback>> | null = null;
		let usedPreload = false;
		if (gaplessPreloadRef.current?.trackId === trackId) {
			srcUrl = gaplessPreloadRef.current.srcUrl;
			usedPreload = true;
			gaplessPreloadRef.current = null;
		} else if (gaplessPreloadRef.current) {
			if (gaplessPreloadRef.current.isObjectUrl) URL.revokeObjectURL(gaplessPreloadRef.current.srcUrl);
			gaplessPreloadRef.current = null;
		}
		if (!usedPreload) {
			if (needsUniversalFirst) {
				universalAudioAttemptedRef.current.add(trackId);
				const ac = new AbortController();
				universalAudioAbortRef.current = ac;
				const toastTimer = window.setTimeout(() => {
					if (playSeqRef.current === mySeq && !ac.signal.aborted) showToast("Decoding audio format...");
				}, 350);
				try {
					universalDecoded = await prepareUniversalAudioPlayback(target, { signal: ac.signal });
				} catch (err) {
					window.clearTimeout(toastTimer);
					if (ac.signal.aborted || err instanceof DOMException && err.name === "AbortError" || playSeqRef.current !== mySeq) return;
					showToast(err instanceof Error ? err.message : "Unable to decode audio file.");
					setIsPlaying(false);
					return;
				}
				window.clearTimeout(toastTimer);
				if (ac.signal.aborted || playSeqRef.current !== mySeq) return;
				srcUrl = URL.createObjectURL(universalDecoded.blob);
			} else if (target.nativeUrl) srcUrl = target.nativeUrl;
			else if (target.file) {
				resolvedFileDirect = target.file;
				srcUrl = URL.createObjectURL(target.file);
			} else {
				resolvedFileDirect = await resolveEntryFile(target);
				if (playSeqRef.current !== mySeq) return;
				if (!resolvedFileDirect) {
					showToast("Unable to read audio file.");
					return;
				}
				srcUrl = URL.createObjectURL(resolvedFileDirect);
			}
		}
		if (!srcUrl) return;
		if (!audioRef.current) audioRef.current = new Audio();
		const audio = audioRef.current;
		if (currentObjectUrlRef.current && currentObjectUrlRef.current !== srcUrl) {
			URL.revokeObjectURL(currentObjectUrlRef.current);
			currentObjectUrlRef.current = null;
		}
		if (srcUrl.startsWith("blob:")) currentObjectUrlRef.current = srcUrl;
		const prev = trackRecordsRef.current[trackId];
		const knownDur = (prev?.duration && prev.duration > 0 ? prev.duration : universalDecoded?.durationSec) || 0;
		const isBook = Boolean(prev?.isAudiobook);
		let resumeTarget: number | null = null;
		if (options?.restart) resumeTarget = 0;
		else if (typeof options?.startAtSec === "number") resumeTarget = Math.max(0, options.startAtSec);
		else if (isBook && !prev?.completed && (prev?.resumePositionSec || 0) > 5 && (knownDur <= 0 || (prev?.resumePositionSec || 0) < knownDur - 5)) resumeTarget = prev?.resumePositionSec ?? null;
		pendingSeekRef.current = resumeTarget;
		const activeSpeed = isBook ? audiobookSpeed : audioSettingsRef.current.playbackSpeed;
		audio.src = srcUrl;
		audio.playbackRate = activeSpeed;
		if ("preservesPitch" in audio) audio.preservesPitch = audioSettingsRef.current.preservePitch;
		setCurrentTrackId(trackId);
		setDuration(knownDur > 0 ? knownDur : 0);
		setCurrentTime(resumeTarget ?? 0);
		const immediateTitle = prev?.title || universalDecoded?.title || target.name.replace(/\.[^.]+$/, "");
		const immediateArtist = prev?.artist || universalDecoded?.artist || "<unknown>";
		const immediateAlbum = prev?.album || universalDecoded?.album || target.folderPath.split("/").pop() || "";
		const cachedArt = getCachedLockScreenArtworkDataUrl(prev?.coverBlob);
		const decoderModeCode = audioSettingsRef.current.decoder === "ffmpeg" ? "SW" : "HW";
		configureNativeMediaController({
			preferHardwareDecoder: decoderModeCode === "HW",
			decoderMode: decoderModeCode,
			isVideo: false,
			title: immediateTitle
		});
		requestVideoHardwareAcceleration({
			keepScreenOn: false,
			preferHighRes: true
		});
		syncAndroidMediaNotification({
			title: immediateTitle,
			artist: immediateArtist,
			album: immediateAlbum,
			isPlaying: true,
			isFavorite: Boolean(prev?.isFavorite),
			durationSec: knownDur,
			positionSec: resumeTarget ?? 0,
			playbackRate: activeSpeed,
			artworkDataUrl: cachedArt
		});
		try {
			await playAudioWithFade({ skipFadeIn: Boolean(options?.gaplessAdvance) });
			if (playSeqRef.current !== mySeq) return;
			if (pendingSeekRef.current !== null && audio.readyState >= 1) {
				audio.currentTime = pendingSeekRef.current;
				setCurrentTime(pendingSeekRef.current);
				pendingSeekRef.current = null;
			}
			setIsPlaying(true);
		} catch (playErr) {
			if (playSeqRef.current !== mySeq) return;
			if (!(playErr instanceof DOMException && playErr.name === "AbortError") && !needsUniversalFirst && !universalAudioAttemptedRef.current.has(trackId)) {
				fallbackUniversalDecodeTrack(trackId);
				return;
			}
			setIsPlaying(false);
		}
		let resolvedCover = prev?.coverBlob;
		let resolvedTitle = prev?.title || universalDecoded?.title;
		let resolvedArtist = prev?.artist && prev.artist !== "<unknown>" ? prev.artist : universalDecoded?.artist || prev?.artist;
		let resolvedAlbum = prev?.album || universalDecoded?.album;
		let resolvedGenre = prev?.genre || universalDecoded?.genre;
		let resolvedYear = prev?.year ?? universalDecoded?.year;
		let resolvedLyrics = prev?.lyrics;
		let resolvedDur = knownDur > 0 ? knownDur : Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
		const needsFreshMeta = (prev?.metaParserVersion ?? 0) < 4;
		if (!resolvedCover || !resolvedDur || resolvedDur <= 0 || needsFreshMeta || !resolvedLyrics) {
			if (target.nativePath && isNativeAndroidStorageAvailable()) {
				const nativeMeta = await getNativeAudioMetadata(target.nativePath);
				if (nativeMeta) {
					if (!resolvedTitle && nativeMeta.title) resolvedTitle = nativeMeta.title;
					if ((!resolvedArtist || resolvedArtist === "<unknown>") && nativeMeta.artist) resolvedArtist = nativeMeta.artist;
					if (!resolvedAlbum && nativeMeta.album) resolvedAlbum = nativeMeta.album;
					if (!resolvedGenre && nativeMeta.genre) resolvedGenre = nativeMeta.genre;
					if (resolvedYear === undefined && nativeMeta.year !== undefined) resolvedYear = nativeMeta.year;
					if (nativeMeta.duration && nativeMeta.duration > 0) resolvedDur = nativeMeta.duration;
					if ((!resolvedCover || needsFreshMeta) && !prev?.hasCustomCover && nativeMeta.artworkDataUrl) resolvedCover = await dataUrlToBlob(nativeMeta.artworkDataUrl);
				}
				if (!resolvedLyrics && needsFreshMeta) {
					const nativeFile = resolvedFileDirect || await resolveEntryFile(target);
					if (nativeFile) {
						const pNativeTags = await parseAudioFileTags(nativeFile).catch(() => null);
						if (pNativeTags?.lyrics) resolvedLyrics = pNativeTags.lyrics;
					}
				}
			} else if (!needsUniversalFirst) {
				const fileForTags = resolvedFileDirect || await resolveEntryFile(target);
				if (fileForTags) {
					const [parsed, probed] = await Promise.all([!resolvedCover || needsFreshMeta || !resolvedLyrics ? parseAudioFileTags(fileForTags) : Promise.resolve(null), !resolvedDur || resolvedDur <= 0 ? probeAudioDuration(fileForTags) : Promise.resolve(resolvedDur)]);
					if (parsed) {
						if ((!resolvedCover || needsFreshMeta) && !prev?.hasCustomCover && parsed.coverBlob) resolvedCover = parsed.coverBlob;
						if (!resolvedTitle && parsed.title) resolvedTitle = parsed.title;
						if ((!resolvedArtist || resolvedArtist === "<unknown>") && parsed.artist) resolvedArtist = parsed.artist;
						if (!resolvedAlbum && parsed.album) resolvedAlbum = parsed.album;
						if (!resolvedGenre && parsed.genre) resolvedGenre = parsed.genre;
						if (resolvedYear === undefined && parsed.year !== undefined) resolvedYear = parsed.year;
						if (!resolvedLyrics && parsed.lyrics) resolvedLyrics = parsed.lyrics;
					}
					if (probed > 0) resolvedDur = probed;
				}
			}
			if (!resolvedCover && !prev?.hasCustomCover) {
				const folderImg = findFolderCoverEntry(entriesRef.current.filter((e) => e.category === "image" && e.folderPath === target.folderPath));
				if (folderImg) resolvedCover = await resolveEntryFile(folderImg) || undefined;
			}
			if (!resolvedLyrics) {
				const targetBase = target.name.replace(/\.[^.]+$/, "").trim().toLowerCase();
				const sameFolderSidecars = entriesRef.current.filter((e) => e.folderPath === target.folderPath && (e.extension.toLowerCase() === "lrc" || e.extension.toLowerCase() === "txt"));
				const sidecar = sameFolderSidecars.find((e) => e.extension.toLowerCase() === "lrc" && e.name.replace(/\.[^.]+$/, "").trim().toLowerCase() === targetBase) || sameFolderSidecars.find((e) => e.extension.toLowerCase() === "txt" && e.name.replace(/\.[^.]+$/, "").trim().toLowerCase() === targetBase);
				if (sidecar) {
					const sidecarFile = await resolveEntryFile(sidecar).catch(() => null);
					if (sidecarFile) {
						const txt = (await sidecarFile.text().catch(() => "")).replace(/^\uFEFF/, "").trim();
						if (txt) resolvedLyrics = txt;
					}
				}
			}
		}
		if (resolvedDur > 0 && currentTrackIdRef.current === trackId) setDuration(resolvedDur);
		const playNow = Date.now();
		const updated = {
			...prev,
			id: trackId,
			title: resolvedTitle || target.name.replace(/\.[^.]+$/, ""),
			artist: resolvedArtist || "<unknown>",
			album: resolvedAlbum || target.folderPath.split("/").pop() || "",
			genre: resolvedGenre || "",
			year: resolvedYear,
			lyrics: resolvedLyrics,
			duration: resolvedDur,
			coverBlob: resolvedCover,
			hasCustomCover: prev === null || prev === undefined ? undefined : prev.hasCustomCover,
			metaParserVersion: 4,
			playCount: ((prev === null || prev === undefined ? undefined : prev.playCount) || 0) + 1,
			lastPlayedAt: playNow,
			playHistory: [...(prev?.playHistory || []).slice(-49), playNow],
			relativePath: target.relativePath,
			folderPath: target.folderPath,
			fileName: target.name,
			addedAt: (prev === null || prev === undefined ? undefined : prev.addedAt) || target.lastModified,
			isFavorite: (prev === null || prev === undefined ? undefined : prev.isFavorite) || false,
			resumePositionSec: (options === null || options === undefined ? undefined : options.restart) ? 0 : (prev === null || prev === undefined ? undefined : prev.resumePositionSec) || 0,
			completed: (options === null || options === undefined ? undefined : options.restart) ? false : (prev === null || prev === undefined ? undefined : prev.completed) || false,
			bookmarks: prev === null || prev === undefined ? undefined : prev.bookmarks
		};
		trackRecordsRef.current = {
			...trackRecordsRef.current,
			[trackId]: updated
		};
		await saveTrackRecord(updated);
		setTrackRecords((r) => ({
			...r,
			[trackId]: updated
		}));
	}, [
		audioEntries,
		queueIds,
		audiobookSpeed,
		showToast,
		persistAudiobookProgress,
		fallbackUniversalDecodeTrack,
		isAudioEffectivelyMuted,
		playAudioWithFade
	]);
	const playTrackByIdRef = useRef(playTrackById);
	playTrackByIdRef.current = playTrackById;
	useEffect(() => {
		var _trackRecords$current;
		const audio = audioRef.current;
		if (!audio) return;
		audio.playbackRate = Boolean(currentTrackId && ((_trackRecords$current = trackRecords[currentTrackId]) === null || _trackRecords$current === undefined ? undefined : _trackRecords$current.isAudiobook)) ? audiobookSpeed : audioSettings.playbackSpeed;
		if ("preservesPitch" in audio) audio.preservesPitch = audioSettings.preservePitch;
	}, [
		currentTrackId,
		trackRecords,
		audiobookSpeed,
		audioSettings.playbackSpeed,
		audioSettings.preservePitch
	]);
	const handleNextTrack = useCallback((options?: { gaplessAdvance?: boolean }) => {
		if (queueIds.length === 0) return;
		if (repeatMode === "one" && currentTrackId) {
			if (audioRef.current) {
				audioRef.current.currentTime = 0;
				playAudioWithFade({ skipFadeIn: options?.gaplessAdvance });
			}
			return;
		}
		if (shuffle && queueIds.length > 1) {
			const others = queueIds.filter((id) => id !== currentTrackId);
			const nextId = others[Math.floor(Math.random() * others.length)];
			playTrackById(nextId, undefined, { gaplessAdvance: options?.gaplessAdvance, preservePlaylist: true });
			return;
		}
		const nextIdx = (currentTrackId ? queueIds.indexOf(currentTrackId) : -1) + 1;
		if (nextIdx < queueIds.length) playTrackById(queueIds[nextIdx], undefined, { gaplessAdvance: options?.gaplessAdvance, preservePlaylist: true });
		else if (repeatMode === "all" && queueIds.length > 0) playTrackById(queueIds[0], undefined, { gaplessAdvance: options?.gaplessAdvance, preservePlaylist: true });
		else setIsPlaying(false);
	}, [
		queueIds,
		currentTrackId,
		shuffle,
		repeatMode,
		playTrackById,
		playAudioWithFade
	]);
	const handlePrevTrack = useCallback(() => {
		if (audioRef.current && audioRef.current.currentTime > 3) {
			audioRef.current.currentTime = 0;
			return;
		}
		if (queueIds.length === 0) return;
		const idx = currentTrackId ? queueIds.indexOf(currentTrackId) : 0;
		const prevIdx = idx > 0 ? idx - 1 : queueIds.length - 1;
		playTrackById(queueIds[prevIdx], undefined, { preservePlaylist: true });
	}, [
		queueIds,
		currentTrackId,
		playTrackById
	]);
	const preloadNextForGapless = useCallback(async (activeId: string) => {
		if (!audioSettingsRef.current.gaplessPlayback || shuffle || repeatMode === "one") return;
		const nextIdx = queueIds.indexOf(activeId) + 1;
		const nextId = nextIdx < queueIds.length ? queueIds[nextIdx] : repeatMode === "all" && queueIds.length > 0 ? queueIds[0] : null;
		if (!nextId || nextId === activeId) return;
		if (gaplessPreloadRef.current?.trackId === nextId) return;
		if (gaplessPreloadingIdRef.current === nextId) return;
		const entry = audioEntriesRef.current.find((e) => e.id === nextId);
		if (!entry) return;
		const ext = getExtension(entry.name);
		const dec = audioSettingsRef.current.decoder;
		if (dec === "ffmpeg" ? true : dec === "system" ? isDirectJsDecodableExtension(ext) || universalAudioRequiredRef.current.has(nextId) : universalAudioRequiredRef.current.has(nextId) || shouldPreferUniversalAudioDecode(entry)) return;
		gaplessPreloadingIdRef.current = nextId;
		try {
			let url: string | null = null;
			let isObj = false;
			if (entry.nativeUrl) url = entry.nativeUrl;
			else if (entry.file) {
				url = URL.createObjectURL(entry.file);
				isObj = true;
			} else {
				const f = await resolveEntryFile(entry);
				if (f) {
					url = URL.createObjectURL(f);
					isObj = true;
				}
			}
			if (!url) return;
			if (gaplessPreloadRef.current?.isObjectUrl) URL.revokeObjectURL(gaplessPreloadRef.current.srcUrl);
			gaplessPreloadRef.current = {
				trackId: nextId,
				srcUrl: url,
				isObjectUrl: isObj
			};
		} finally {
			if (gaplessPreloadingIdRef.current === nextId) gaplessPreloadingIdRef.current = null;
		}
	}, [
		queueIds,
		repeatMode,
		shuffle
	]);
	const lastMediaPosSyncRef = useRef(0);
	useEffect(() => {
		if (!audioRef.current) audioRef.current = new Audio();
		const audio = audioRef.current;
		const onTime = () => {
			var _trackRecordsRef$curr2;
			const pos = audio.currentTime || 0;
			setCurrentTime(pos);
			const now = Date.now();
			const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
			const activeId = currentTrackIdRef.current;
			const activeSpeed = Boolean(activeId && ((_trackRecordsRef$curr2 = trackRecordsRef.current[activeId]) === null || _trackRecordsRef$curr2 === undefined ? undefined : _trackRecordsRef$curr2.isAudiobook)) ? audiobookSpeed : audioSettingsRef.current.playbackSpeed;
			if (now - lastMediaPosSyncRef.current >= 950) {
				lastMediaPosSyncRef.current = now;
				updateAndroidMediaPosition(dur, pos, !audio.paused, activeSpeed);
			}
			if (activeId && now - lastProgressSavedAtRef.current >= 3e3) {
				lastProgressSavedAtRef.current = now;
				persistAudiobookProgress(activeId, pos, dur);
			}
			if (activeId && dur > 1.5 && audioSettingsRef.current.gaplessPlayback && !audio.paused) {
				const remaining = dur - pos;
				if (remaining <= 10) preloadNextForGapless(activeId);
				if (remaining <= .055 && remaining >= 0 && gaplessTriggeredIdRef.current !== activeId) {
					gaplessTriggeredIdRef.current = activeId;
					persistAudiobookProgress(activeId, dur, dur, true);
					handleNextTrack({ gaplessAdvance: true });
				}
			}
		};
		const onDur = () => {
			var _trackRecordsRef$curr3;
			const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
			setDuration(dur);
			if (pendingSeekRef.current !== null && dur > 0) {
				const clamped = Math.min(Math.max(0, pendingSeekRef.current), Math.max(0, dur - 1));
				audio.currentTime = clamped;
				setCurrentTime(clamped);
				pendingSeekRef.current = null;
			}
			const activeId = currentTrackIdRef.current;
			if (activeId && dur > 0) {
				const rec = trackRecordsRef.current[activeId];
				if (!rec || !rec.duration || Math.abs(rec.duration - dur) > 1) {
					const entry = audioEntriesRef.current.find((e) => e.id === activeId);
					const updated = {
						...rec,
						id: activeId,
						title: (rec === null || rec === undefined ? undefined : rec.title) || (entry === null || entry === undefined ? undefined : entry.name.replace(/\.[^.]+$/, "")) || "Track",
						artist: (rec === null || rec === undefined ? undefined : rec.artist) || "<unknown>",
						album: (rec === null || rec === undefined ? undefined : rec.album) || (entry === null || entry === undefined ? undefined : entry.folderPath.split("/").pop()) || "",
						genre: (rec === null || rec === undefined ? undefined : rec.genre) || "",
						duration: dur,
						playCount: (rec === null || rec === undefined ? undefined : rec.playCount) || 0,
						lastPlayedAt: (rec === null || rec === undefined ? undefined : rec.lastPlayedAt) || 0,
						addedAt: (rec === null || rec === undefined ? undefined : rec.addedAt) || (entry === null || entry === undefined ? undefined : entry.lastModified) || Date.now(),
						isFavorite: (rec === null || rec === undefined ? undefined : rec.isFavorite) || false
					};
					trackRecordsRef.current = {
						...trackRecordsRef.current,
						[activeId]: updated
					};
					setTrackRecords((prev) => ({
						...prev,
						[activeId]: updated
					}));
					saveTrackRecord(updated);
				}
			}
			const isBook = Boolean(activeId && ((_trackRecordsRef$curr3 = trackRecordsRef.current[activeId]) === null || _trackRecordsRef$curr3 === undefined ? undefined : _trackRecordsRef$curr3.isAudiobook));
			updateAndroidMediaPosition(dur, audio.currentTime || 0, !audio.paused, isBook ? audiobookSpeed : audioSettingsRef.current.playbackSpeed);
		};
		const onPlay = () => {
			var _trackRecordsRef$curr4;
			setIsPlaying(true);
			const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
			const isBook = Boolean(currentTrackIdRef.current && ((_trackRecordsRef$curr4 = trackRecordsRef.current[currentTrackIdRef.current]) === null || _trackRecordsRef$curr4 === undefined ? undefined : _trackRecordsRef$curr4.isAudiobook));
			updateAndroidMediaPosition(dur, audio.currentTime || 0, true, isBook ? audiobookSpeed : audioSettingsRef.current.playbackSpeed);
		};
		const onPause = () => {
			var _trackRecordsRef$curr5;
			setIsPlaying(false);
			const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
			const isBook = Boolean(currentTrackIdRef.current && ((_trackRecordsRef$curr5 = trackRecordsRef.current[currentTrackIdRef.current]) === null || _trackRecordsRef$curr5 === undefined ? undefined : _trackRecordsRef$curr5.isAudiobook));
			updateAndroidMediaPosition(dur, audio.currentTime || 0, false, isBook ? audiobookSpeed : audioSettingsRef.current.playbackSpeed);
			if (currentTrackIdRef.current) persistAudiobookProgress(currentTrackIdRef.current, audio.currentTime || 0, dur);
		};
		const onEnded = () => {
			const activeId = currentTrackIdRef.current;
			if (activeId && gaplessTriggeredIdRef.current === activeId) return;
			if (activeId) {
				const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
				persistAudiobookProgress(activeId, dur, dur, true);
			}
			handleNextTrack({ gaplessAdvance: audioSettingsRef.current.gaplessPlayback });
		};
		const onError = () => {
			const activeId = currentTrackIdRef.current;
			if (!activeId || !audio.getAttribute("src")) return;
			if (!universalAudioAttemptedRef.current.has(activeId)) fallbackUniversalDecodeTrack(activeId);
			else setIsPlaying(false);
		};
		audio.addEventListener("timeupdate", onTime);
		audio.addEventListener("loadedmetadata", onDur);
		audio.addEventListener("durationchange", onDur);
		audio.addEventListener("play", onPlay);
		audio.addEventListener("pause", onPause);
		audio.addEventListener("ended", onEnded);
		audio.addEventListener("error", onError);
		return () => {
			audio.removeEventListener("timeupdate", onTime);
			audio.removeEventListener("loadedmetadata", onDur);
			audio.removeEventListener("durationchange", onDur);
			audio.removeEventListener("play", onPlay);
			audio.removeEventListener("pause", onPause);
			audio.removeEventListener("ended", onEnded);
			audio.removeEventListener("error", onError);
		};
	}, [
		handleNextTrack,
		persistAudiobookProgress,
		audiobookSpeed,
		fallbackUniversalDecodeTrack,
		preloadNextForGapless
	]);
	const handleToggleFavorite = useCallback(async (trackId: string) => {
		const entry = audioEntriesRef.current.find((e) => e.id === trackId);
		const prev = trackRecordsRef.current[trackId];
		const updated: TrackRecord = {
			...prev,
			id: trackId,
			title: prev?.title || entry?.name.replace(/\.[^.]+$/, "") || "Track",
			artist: prev?.artist || "<unknown>",
			album: prev?.album || "",
			genre: prev?.genre || "",
			year: prev?.year,
			duration: prev?.duration || 0,
			coverBlob: prev?.coverBlob,
			hasCustomCover: prev?.hasCustomCover,
			playCount: prev?.playCount || 0,
			lastPlayedAt: prev?.lastPlayedAt || 0,
			addedAt: prev?.addedAt || entry?.lastModified || Date.now(),
			isFavorite: !(prev?.isFavorite || false)
		};
		trackRecordsRef.current = {
			...trackRecordsRef.current,
			[trackId]: updated
		};
		setTrackRecords((r) => ({
			...r,
			[trackId]: updated
		}));
		await saveTrackRecord(updated);
	}, []);
	useEffect(() => {
		const onSeekTo = (sec: number) => {
			if (!audioRef.current) return;
			const dur = Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : duration;
			const clamped = Math.max(0, dur > 0 ? Math.min(dur, sec) : sec);
			audioRef.current.currentTime = clamped;
			setCurrentTime(clamped);
			const isBook = Boolean(currentTrackIdRef.current && trackRecordsRef.current[currentTrackIdRef.current]?.isAudiobook);
			updateAndroidMediaPosition(dur, clamped, !audioRef.current.paused, isBook ? audiobookSpeed : audioSettingsRef.current.playbackSpeed);
		};
		const onStop = () => {
			cancelVolumeFade();
			pausedByMuteRef.current = false;
			pausedByFocusRef.current = false;
			if (audioRef.current) {
				audioRef.current.pause();
				audioRef.current.currentTime = 0;
				audioRef.current.volume = getTargetPlaybackVolume();
			}
			if (ambientAudioRef.current && !ambientAudioRef.current.paused) ambientAudioRef.current.pause();
			if (ambientAudioConfigRef.current.playMode === "always" && ambientAudioConfigRef.current.enabled) {
				const pausedCfg = {
					...ambientAudioConfigRef.current,
					enabled: false
				};
				setAmbientAudioConfig(pausedCfg);
				saveAmbientAudioConfig(pausedCfg);
			}
			setIsPlaying(false);
			setCurrentTime(0);
			clearAndroidMediaNotification();
		};
		const registerAudioNavigatorHandlers = () => {
			if (!("mediaSession" in navigator)) return;
			const safeSetHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
				try {
					navigator.mediaSession.setActionHandler(action, handler);
				} catch {}
			};
			safeSetHandler("play", () => {
				if (getActiveMediaSessionOwner() === "video") return;
				const audio = audioRef.current;
				if (currentTrackIdRef.current && (!audio || !audio.getAttribute("src"))) {
					playTrackByIdRef.current(currentTrackIdRef.current);
					return;
				}
				playAudioWithFade();
			});
			safeSetHandler("pause", () => {
				if (getActiveMediaSessionOwner() === "video") return;
				pauseAudioWithFade();
			});
			safeSetHandler("previoustrack", () => {
				if (getActiveMediaSessionOwner() === "video") return;
				handlePrevTrack();
			});
			safeSetHandler("nexttrack", () => {
				if (getActiveMediaSessionOwner() === "video") return;
				handleNextTrack();
			});
			safeSetHandler("stop", () => {
				if (getActiveMediaSessionOwner() === "video") return;
				onStop();
			});
			safeSetHandler("seekbackward", (details) => {
				if (getActiveMediaSessionOwner() === "video") return;
				const offset = details.seekOffset || 10;
				onSeekTo((audioRef.current?.currentTime || 0) - offset);
			});
			safeSetHandler("seekforward", (details) => {
				if (getActiveMediaSessionOwner() === "video") return;
				const offset = details.seekOffset || 10;
				onSeekTo((audioRef.current?.currentTime || 0) + offset);
			});
			safeSetHandler("seekto", (details) => {
				if (getActiveMediaSessionOwner() === "video") return;
				if (typeof details.seekTime === "number") onSeekTo(details.seekTime);
			});
		};
		registerAudioNavigatorHandlers();
		const unsubscribeOwner = subscribeMediaSessionOwner((owner) => {
			if (owner === "video") {
				if (audioRef.current && !audioRef.current.paused) {
					pauseAudioWithFade({ immediate: true });
				}
			} else {
				registerAudioNavigatorHandlers();
			}
		});
		const unsubscribeNative = subscribeNativeMediaActions({
			onPlay: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				const audio = audioRef.current;
				if (currentTrackIdRef.current && (!audio || !audio.getAttribute("src"))) {
					playTrackByIdRef.current(currentTrackIdRef.current);
					return;
				}
				playAudioWithFade();
			},
			onPause: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				pauseAudioWithFade();
			},
			onPrev: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				handlePrevTrack();
			},
			onNext: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				handleNextTrack();
			},
			onFavorite: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				if (currentTrackIdRef.current) handleToggleFavorite(currentTrackIdRef.current);
			},
			onSeekTo: (sec) => {
				if (getActiveMediaSessionOwner() === "video") return;
				onSeekTo(sec);
			},
			onStop: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				onStop();
			},
			onFocusPause: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				if (audioRef.current && !audioRef.current.paused) {
					pausedByFocusRef.current = true;
					pauseAudioWithFade({ immediate: true });
				}
			},
			onFocusRegain: () => {
				if (getActiveMediaSessionOwner() === "video") return;
				if (pausedByFocusRef.current && audioSettingsRef.current.audioFocusLevel >= 4 && audioRef.current?.paused && currentTrackIdRef.current) {
					pausedByFocusRef.current = false;
					playAudioWithFade();
				}
			},
			onFocusDuck: (ducked) => {
				if (getActiveMediaSessionOwner() === "video") return;
				focusDuckRef.current = ducked;
				if (audioRef.current && !fadingOutRef.current) audioRef.current.volume = getTargetPlaybackVolume();
			}
		});
		const unsubscribeScreenState = subscribeNativeScreenState(({ screenOn, idleMs }) => {
			if (screenOn || getActiveMediaSessionOwner() === "video") return;
			const behavior = audioSettingsRef.current.screenOffBehavior ?? "pause-inactive";
			const shouldPause = behavior === "pause-always" || (behavior === "pause-inactive" && idleMs >= 14e3);
			if (!shouldPause) return;
			if (audioRef.current && !audioRef.current.paused) {
				pauseAudioWithFade({ immediate: true });
			}
			if (ambientAudioRef.current && !ambientAudioRef.current.paused) {
				ambientAudioRef.current.pause();
			}
		});
		return () => {
			unsubscribeOwner();
			unsubscribeNative();
			unsubscribeScreenState();
		};
	}, [
		handlePrevTrack,
		handleNextTrack,
		handleToggleFavorite,
		duration,
		audiobookSpeed,
		cancelVolumeFade,
		getTargetPlaybackVolume,
		pauseAudioWithFade,
		playAudioWithFade
	]);
	const activeCoverBlob = currentTrackId ? trackRecords[currentTrackId]?.coverBlob : undefined;
	const activeTrackIsFavorite = currentTrackId ? Boolean(trackRecords[currentTrackId]?.isFavorite) : false;
	const activeTrackTitle = currentTrackId ? trackRecords[currentTrackId]?.title || audioEntries.find((e) => e.id === currentTrackId)?.name.replace(/\.[^.]+$/, "") || "Fang of Justice" : "";
	const activeTrackArtist = currentTrackId ? trackRecords[currentTrackId]?.artist || "<unknown>" : "";
	const activeTrackAlbum = currentTrackId ? trackRecords[currentTrackId]?.album || "" : "";
	const activeRecordDuration = currentTrackId ? trackRecords[currentTrackId]?.duration || 0 : 0;
	useEffect(() => {
		if (!currentTrackId) {
			clearAndroidMediaNotification();
			return;
		}
		let cancelled = false;
		const effectiveDur = duration > 0 ? duration : audioRef.current?.duration && Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : activeRecordDuration;
		const activeRate = Boolean(trackRecords[currentTrackId]?.isAudiobook) ? audiobookSpeed : audioSettings.playbackSpeed;
		const cachedArt = getCachedLockScreenArtworkDataUrl(activeCoverBlob);
		syncAndroidMediaNotification({
			title: activeTrackTitle,
			artist: activeTrackArtist,
			album: activeTrackAlbum,
			isPlaying,
			isFavorite: activeTrackIsFavorite,
			durationSec: effectiveDur,
			positionSec: audioRef.current?.currentTime || 0,
			playbackRate: activeRate,
			artworkDataUrl: cachedArt
		});
		if (activeCoverBlob && !cachedArt) (async () => {
			const dataUrl = await blobToLockScreenDataUrl(activeCoverBlob);
			if (cancelled || !dataUrl) return;
			const latestDur = duration > 0 ? duration : audioRef.current?.duration && Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : activeRecordDuration;
			await syncAndroidMediaNotification({
				title: activeTrackTitle,
				artist: activeTrackArtist,
				album: activeTrackAlbum,
				isPlaying,
				isFavorite: activeTrackIsFavorite,
				durationSec: latestDur,
				positionSec: audioRef.current?.currentTime || 0,
				playbackRate: activeRate,
				artworkDataUrl: dataUrl
			});
		})();
		return () => {
			cancelled = true;
		};
	}, [
		currentTrackId,
		activeTrackTitle,
		activeTrackArtist,
		activeTrackAlbum,
		activeCoverBlob,
		activeTrackIsFavorite,
		activeRecordDuration,
		trackRecords,
		isPlaying,
		duration,
		audiobookSpeed,
		audioSettings.playbackSpeed
	]);
	const handleTogglePlayPause = () => {
		const audio = audioRef.current;
		if (!audio || !currentTrackId) {
			const normalSongs = audioEntries.filter((e) => {
				var _trackRecordsRef$curr7;
				return !((_trackRecordsRef$curr7 = trackRecordsRef.current[e.id]) === null || _trackRecordsRef$curr7 === undefined ? undefined : _trackRecordsRef$curr7.isAudiobook);
			});
			const firstSong = normalSongs[0] || audioEntries[0];
			if (firstSong) {
				const list = (normalSongs.length > 0 ? normalSongs : audioEntries).map((e) => e.id);
				playTrackById(firstSong.id, list);
			}
			return;
		}
		if (!audio.getAttribute("src")) {
			playTrackById(currentTrackId, undefined, { preservePlaylist: true });
			return;
		}
		if (audio.paused || fadingOutRef.current) playAudioWithFade();
		else pauseAudioWithFade();
	};
	const handleSeek = (sec: number) => {
		setCurrentTime(sec);
		if (audioRef.current) {
			audioRef.current.currentTime = sec;
			const dur = Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : duration || activeRecordDuration;
			const isBook = Boolean(currentTrackIdRef.current && trackRecordsRef.current[currentTrackIdRef.current]?.isAudiobook);
			updateAndroidMediaPosition(dur, sec, !audioRef.current.paused, isBook ? audiobookSpeed : audioSettingsRef.current.playbackSpeed);
		}
	};
	const handleVolumeChange = (vol: number) => {
		cancelVolumeFade();
		const clamped = Math.min(1, Math.max(0, vol));
		volumeRef.current = clamped;
		setVolume(clamped);
		const targetVol = focusDuckRef.current ? clamped * .25 : clamped;
		if (audioRef.current) audioRef.current.volume = targetVol;
		if (clamped <= .001 || nativeSystemMutedRef.current) {
			if (audioSettingsRef.current.pauseWhenMuted && audioRef.current && !audioRef.current.paused) {
				pausedByMuteRef.current = true;
				pauseAudioWithFade({ immediate: true });
			}
		} else if (audioSettingsRef.current.resumeWhenUnmuted && pausedByMuteRef.current) {
			if (audioRef.current && audioRef.current.paused && currentTrackIdRef.current) {
				pausedByMuteRef.current = false;
				playAudioWithFade();
			}
		}
	};
	const handleSaveTrackMetadata = async (entryId: string, updates: {
		title?: string;
		artist?: string;
		album?: string;
		genre?: string;
		year?: number;
		lyrics?: string;
		coverBlob?: Blob | null;
		exportCopy?: boolean;
	}) => {
		const entry = entriesRef.current.find((e) => e.id === entryId) || audioEntries.find((e) => e.id === entryId);
		const prev = trackRecordsRef.current[entryId];
		const preservedDate = entry && preservedOriginalDatesRef.current[entry.name] || (prev?.originalFileDate && prev.originalFileDate > 0 ? prev.originalFileDate : 0) || (prev?.addedAt && prev.addedAt > 0 ? prev.addedAt : 0) || (entry?.lastModified && entry.lastModified > 0 ? entry.lastModified : 0) || Date.now();
		if (entry?.name && preservedDate > 0) preservedOriginalDatesRef.current[entry.name] = preservedDate;
		const nextTitle = updates.title !== undefined ? updates.title : prev?.title || entry?.name.replace(/\.[^.]+$/, "") || "";
		const nextArtist = updates.artist !== undefined ? updates.artist : prev?.artist || "<unknown>";
		const nextAlbum = updates.album !== undefined ? updates.album : prev?.album || entry?.folderPath.split("/").pop() || "";
		const nextGenre = updates.genre !== undefined ? updates.genre : prev?.genre || "";
		const nextYear = "year" in updates ? updates.year : prev?.year;
		const nextLyrics = updates.lyrics !== undefined ? updates.lyrics.trim() || undefined : prev?.lyrics;
		const nextCover = updates.coverBlob === null ? undefined : updates.coverBlob !== undefined ? updates.coverBlob : prev?.coverBlob;
		const nextHasCustomCover = updates.coverBlob === null ? false : updates.coverBlob !== undefined ? true : Boolean(prev?.hasCustomCover && nextCover);
		const updated: TrackRecord = {
			...prev,
			id: entryId,
			title: nextTitle,
			artist: nextArtist,
			album: nextAlbum,
			genre: nextGenre,
			year: nextYear,
			lyrics: nextLyrics,
			duration: prev?.duration || 0,
			coverBlob: nextCover,
			hasCustomCover: nextHasCustomCover,
			metaParserVersion: 4,
			playCount: prev?.playCount || 0,
			lastPlayedAt: prev?.lastPlayedAt || 0,
			addedAt: preservedDate,
			originalFileDate: preservedDate,
			importedAt: prev?.importedAt ?? preservedDate,
			isFavorite: prev?.isFavorite || false
		};
		trackRecordsRef.current = {
			...trackRecordsRef.current,
			[entryId]: updated
		};
		await saveTrackRecord(updated);
		setTrackRecords((r) => ({
			...r,
			[entryId]: updated
		}));
		let wroteToStorage = false;
		let exportedCopy = false;
		let storageLocation: string | undefined;
		if (entry) {
			const sourceFile = await resolveEntryFile(entry);
			if (sourceFile) {
				let coverBytes: Uint8Array | undefined;
				let coverMime: string | undefined;
				if (updates.coverBlob instanceof Blob) {
					const prepared = await prepareCoverBytesForEmbedding(updates.coverBlob, 2048);
					coverBytes = prepared.bytes;
					coverMime = prepared.mime;
				}
				const built = await buildUpdatedAudioFileBuffer(sourceFile, entry.extension, {
					title: nextTitle || undefined,
					artist: nextArtist && nextArtist !== "<unknown>" ? nextArtist : undefined,
					album: nextAlbum || undefined,
					genre: nextGenre || undefined,
					year: nextYear,
					lyrics: updates.lyrics !== undefined ? updates.lyrics.trim() : nextLyrics,
					coverBytes,
					coverMime,
					removeCover: updates.coverBlob === null
				});
				if (built) {
					if (entry.nativePath && isNativeAndroidStorageAvailable()) {
						const nativeRes = await writeNativeAudioFilePreservingDate(entry.nativePath, built.bytes, preservedDate);
						if (nativeRes.written) {
							wroteToStorage = true;
							storageLocation = entry.relativePath || "Internal Storage";
							const nextSize = nativeRes.size ?? built.bytes.byteLength;
							setEntries((curr) => {
								const patched = curr.map((item) => item.id === entryId ? {
									...item,
									size: nextSize,
									lastModified: preservedDate
								} : item);
								saveCachedLibrarySnapshot(patched.filter((e) => e.id.startsWith("native:")), folders, "native", "Internal Storage");
								return patched;
							});
						}
					} else if (entry.handle) {
						if (await writeBytesToFileHandle(entry.handle, built.bytes)) {
							wroteToStorage = true;
							storageLocation = entry.relativePath || entry.name;
							const copy = new Uint8Array(built.bytes.byteLength);
							copy.set(built.bytes);
							const patchedFile = new File([copy.buffer], entry.name, {
								type: built.mime || entry.mimeType,
								lastModified: preservedDate
							});
							setEntries((curr) => {
								const patched = curr.map((item) => item.id === entryId ? {
									...item,
									size: built.bytes.byteLength,
									lastModified: preservedDate,
									file: patchedFile
								} : item);
								saveCachedLibrarySnapshot(patched.filter((e) => e.id.startsWith("fs:")), folders, "fs", rootHandle === null || rootHandle === undefined ? undefined : rootHandle.name);
								return patched;
							});
						}
					} else if (entry.id.startsWith("local:")) {
						const copy = new Uint8Array(built.bytes.byteLength);
						copy.set(built.bytes);
						const updatedBlob = new Blob([copy.buffer], { type: built.mime || entry.mimeType || "audio/mpeg" });
						if (await updateFallbackFileData(entryId, updatedBlob, preservedDate)) {
							wroteToStorage = true;
							storageLocation = "Local App Storage";
							const patchedFile = new File([updatedBlob], entry.name, {
								type: updatedBlob.type,
								lastModified: preservedDate
							});
							setEntries((curr) => curr.map((item) => item.id === entryId ? {
								...item,
								size: updatedBlob.size,
								lastModified: preservedDate,
								file: patchedFile
							} : item));
						}
					}
					if (updates.exportCopy) {
						const copy = new Uint8Array(built.bytes.byteLength);
						copy.set(built.bytes);
						const outBlob = new Blob([copy.buffer], { type: built.mime });
						const dlUrl = URL.createObjectURL(outBlob);
						const a = document.createElement("a");
						a.href = dlUrl;
						a.download = entry.name;
						a.click();
						setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
						exportedCopy = true;
					}
				}
			}
		}
		showToast(wroteToStorage ? "Saved changes to internal storage (song date preserved)" : "Updated artwork, tags & lyrics (song date preserved)");
		return {
			wroteToStorage,
			exportedCopy,
			storageLocation
		};
	};
	const handleAddWallpaperFile = async (file: File, options?: { folderId?: string | null; skipToast?: boolean }) => {
		const isGif = file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif");
		const isVideo = file.type.startsWith("video/") || /\.(mp4|webm)$/i.test(file.name);
		let width: number | undefined;
		let height: number | undefined;
		if (!isVideo) try {
			const url = URL.createObjectURL(file);
			const dims = await new Promise<{ w: number; h: number }>((resolve) => {
				const img = new Image();
				img.onload = () => resolve({
					w: img.naturalWidth,
					h: img.naturalHeight
				});
				img.onerror = () => resolve({
					w: 0,
					h: 0
				});
				img.src = url;
			});
			URL.revokeObjectURL(url);
			if (dims.w > 0) {
				width = dims.w;
				height = dims.h;
			}
		} catch {}
		const durableWallpaperBlob = await materializeFileBlob(file, file.type || (isGif ? "image/gif" : "image/jpeg"));
		const item: WallpaperItem = {
			id: `wp:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
			name: file.name,
			mimeType: file.type || (isGif ? "image/gif" : "image/jpeg"),
			isGif,
			isVideo,
			size: file.size,
			width,
			height,
			createdAt: Date.now(),
			blob: durableWallpaperBlob
		};
		requestPersistentStorage();
		await saveWallpaper(item);
		setWallpapers((prev) => [item, ...prev]);
		const targetFolderId = options?.folderId === undefined ? wallpaperConfigRef.current.activeFolderId : options.folderId;
		if (targetFolderId && targetFolderId !== "all") {
			setWallpaperFolders((prev) => {
				const next = prev.map((f) => f.id === targetFolderId && !f.wallpaperIds.includes(item.id) ? {
					...f,
					wallpaperIds: [item.id, ...f.wallpaperIds]
				} : f);
				saveWallpaperFolders(next);
				return next;
			});
		}
		const curCfg = wallpaperConfigRef.current;
		const nextCfg: WallpaperConfig = {
			...curCfg,
			source: "wallpaper",
			activeWallpaperId: item.id,
			scope: curCfg.scope === "off" ? "global" : curCfg.scope,
			rotationLastChangedAt: Date.now()
		};
		wallpaperConfigRef.current = nextCfg;
		setWallpaperConfig(nextCfg);
		await saveWallpaperConfig(nextCfg);
		if (!options?.skipToast) showToast(`Added "${file.name}" wallpaper`);
	};
	const handleSetSongAsBackground = (trackId: string) => {
		const rec = trackRecordsRef.current[trackId];
		const entry = audioEntriesRef.current.find((e) => e.id === trackId);
		const title = rec?.title || entry?.name.replace(/\.[^.]+$/, "") || "Song";
		if (!rec?.coverBlob) {
			if (entry) setArtworkEntry(entry);
			showToast(`Add cover art to "${title}" to put it in the background`);
			return;
		}
		const nextCfg: WallpaperConfig = {
			...wallpaperConfig,
			source: "pinned-song",
			songTrackId: trackId,
			scope: wallpaperConfig.scope === "off" ? "global" : wallpaperConfig.scope
		};
		setWallpaperConfig(nextCfg);
		saveWallpaperConfig(nextCfg);
		showToast(`Put "${title}" in the background — customize blur & dim in Settings`);
	};
	const handleUpdateWallpaperConfig = useCallback((next: WallpaperConfig) => {
		wallpaperConfigRef.current = next;
		setWallpaperConfig(next);
		saveWallpaperConfig(next);
	}, []);
	const handleCreateWallpaperFolder = useCallback((name: string): WallpaperFolder | null => {
		const clean = name.trim();
		if (!clean) return null;
		const folder: WallpaperFolder = {
			id: `wpf:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
			name: clean,
			wallpaperIds: [],
			createdAt: Date.now()
		};
		setWallpaperFolders((prev) => {
			const next = [folder, ...prev];
			wallpaperFoldersRef.current = next;
			saveWallpaperFolders(next);
			return next;
		});
		showToast(`Created wallpaper folder "${clean}"`);
		return folder;
	}, [showToast]);
	const handleRenameWallpaperFolder = useCallback((folderId: string, newName: string) => {
		const clean = newName.trim();
		if (!clean) return;
		setWallpaperFolders((prev) => {
			const next = prev.map((f) => f.id === folderId ? { ...f, name: clean } : f);
			wallpaperFoldersRef.current = next;
			saveWallpaperFolders(next);
			return next;
		});
		showToast(`Renamed folder to "${clean}"`);
	}, [showToast]);
	const handleDeleteWallpaperFolder = useCallback((folderId: string) => {
		setWallpaperFolders((prev) => {
			const next = prev.filter((f) => f.id !== folderId);
			wallpaperFoldersRef.current = next;
			saveWallpaperFolders(next);
			return next;
		});
		const curCfg = wallpaperConfigRef.current;
		const nextRules = (curCfg.playlistRules || []).filter((r) => r.folderId !== folderId);
		if (curCfg.activeFolderId === folderId || nextRules.length !== (curCfg.playlistRules || []).length) {
			handleUpdateWallpaperConfig({
				...curCfg,
				activeFolderId: curCfg.activeFolderId === folderId ? null : curCfg.activeFolderId,
				playlistRules: nextRules
			});
		}
		showToast("Deleted wallpaper folder (wallpapers kept in All Wallpapers)");
	}, [handleUpdateWallpaperConfig, showToast]);
	const handleSetFolderWallpapers = useCallback((folderId: string, wallpaperIds: string[]) => {
		const deduped = Array.from(new Set(wallpaperIds));
		setWallpaperFolders((prev) => {
			const next = prev.map((f) => f.id === folderId ? { ...f, wallpaperIds: deduped } : f);
			wallpaperFoldersRef.current = next;
			saveWallpaperFolders(next);
			return next;
		});
	}, []);
	const handleToggleWallpaperInFolder = useCallback((folderId: string, wallpaperId: string) => {
		setWallpaperFolders((prev) => {
			const next = prev.map((f) => {
				if (f.id !== folderId) return f;
				const exists = f.wallpaperIds.includes(wallpaperId);
				return {
					...f,
					wallpaperIds: exists ? f.wallpaperIds.filter((id) => id !== wallpaperId) : [wallpaperId, ...f.wallpaperIds]
				};
			});
			wallpaperFoldersRef.current = next;
			saveWallpaperFolders(next);
			return next;
		});
	}, []);
	const handleRotateWallpaperNow = useCallback((override?: { folderId?: string | null; ruleId?: string; order?: "sequential" | "shuffle" }) => {
		const curCfg = wallpaperConfigRef.current;
		const matchedRule = override?.ruleId
			? (curCfg.playlistRules || []).find((r) => r.id === override.ruleId)
			: activePlaylistWallpaperRule;
		const targetFolderId = override?.folderId !== undefined
			? override.folderId
			: matchedRule
				? matchedRule.folderId
				: curCfg.activeFolderId;
		const pool = resolveFolderWallpapers(targetFolderId, wallpapersRef.current, wallpaperFoldersRef.current);
		if (pool.length === 0) {
			showToast("Add wallpapers to this folder first to rotate backgrounds");
			return;
		}
		const order = override?.order || (matchedRule ? matchedRule.order : curCfg.rotationOrder || "sequential");
		const nextWp = pickNextWallpaperFromPool(pool, curCfg.activeWallpaperId, order);
		if (!nextWp) return;
		const now = Date.now();
		const nextCfg: WallpaperConfig = {
			...curCfg,
			source: "wallpaper",
			scope: curCfg.scope === "off" ? "global" : curCfg.scope,
			activeWallpaperId: nextWp.id,
			rotationLastChangedAt: now,
			playlistRules: matchedRule
				? (curCfg.playlistRules || []).map((r) => r.id === matchedRule.id ? { ...r, lastRotatedAt: now } : r)
				: curCfg.playlistRules
		};
		handleUpdateWallpaperConfig(nextCfg);
	}, [activePlaylistWallpaperRule, handleUpdateWallpaperConfig, pickNextWallpaperFromPool, resolveFolderWallpapers, showToast]);
	useEffect(() => {
		const checkRotation = () => {
			const curCfg = wallpaperConfigRef.current;
			if (curCfg.scope === "off") return;
			const allWps = wallpapersRef.current;
			if (allWps.length === 0) return;
			const folderList = wallpaperFoldersRef.current;
			const driverPlId = activePlaylistIdRef.current || curCfg.selectedPlaylistId || null;
			const matchedRule = driverPlId
				? (curCfg.playlistRules || []).find((r) => r.enabled && r.playlistId === driverPlId) || null
				: null;
			const isGlobalRotating = Boolean(curCfg.rotationEnabled && (curCfg.source || "wallpaper") === "wallpaper");
			if (!matchedRule && !isGlobalRotating) return;
			const targetFolderId = matchedRule ? matchedRule.folderId : curCfg.activeFolderId;
			const pool = resolveFolderWallpapers(targetFolderId, allWps, folderList);
			if (pool.length === 0) return;
			const intervalMinutes = clampWallpaperIntervalMinutes(matchedRule ? matchedRule.intervalMinutes : curCfg.rotationIntervalMinutes, matchedRule ? 60 : 1);
			const intervalMs = intervalMinutes * 60 * 1000;
			const order: "sequential" | "shuffle" = matchedRule ? matchedRule.order : curCfg.rotationOrder === "shuffle" ? "shuffle" : "sequential";
			const lastAt = matchedRule ? matchedRule.lastRotatedAt || 0 : curCfg.rotationLastChangedAt || 0;
			const now = Date.now();
			const activeInPool = Boolean(curCfg.activeWallpaperId && pool.some((w) => w.id === curCfg.activeWallpaperId));
			if (matchedRule && curCfg.source !== "wallpaper") return;
			if (!activeInPool) {
				const picked = pickNextWallpaperFromPool(pool, null, order);
				if (!picked) return;
				handleUpdateWallpaperConfig({
					...curCfg,
					source: "wallpaper",
					activeWallpaperId: picked.id,
					rotationLastChangedAt: now,
					playlistRules: matchedRule
						? (curCfg.playlistRules || []).map((r) => r.id === matchedRule.id ? { ...r, lastRotatedAt: now } : r)
						: curCfg.playlistRules
				});
				return;
			}
			if (lastAt === 0) {
				handleUpdateWallpaperConfig({
					...curCfg,
					rotationLastChangedAt: matchedRule ? curCfg.rotationLastChangedAt : now,
					playlistRules: matchedRule
						? (curCfg.playlistRules || []).map((r) => r.id === matchedRule.id ? { ...r, lastRotatedAt: now } : r)
						: curCfg.playlistRules
				});
				return;
			}
			if (pool.length > 1 && now - lastAt >= intervalMs) {
				const picked = pickNextWallpaperFromPool(pool, curCfg.activeWallpaperId, order);
				if (!picked) return;
				handleUpdateWallpaperConfig({
					...curCfg,
					source: "wallpaper",
					activeWallpaperId: picked.id,
					rotationLastChangedAt: now,
					playlistRules: matchedRule
						? (curCfg.playlistRules || []).map((r) => r.id === matchedRule.id ? { ...r, lastRotatedAt: now } : r)
						: curCfg.playlistRules
				});
			}
		};
		checkRotation();
		const timer = window.setInterval(checkRotation, 10000);
		const onVis = () => {
			if (document.visibilityState === "visible") checkRotation();
		};
		document.addEventListener("visibilitychange", onVis);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", onVis);
		};
	}, [handleUpdateWallpaperConfig, pickNextWallpaperFromPool, resolveFolderWallpapers]);
	const handleUpdateAmbientAudioConfig = useCallback((next: AmbientAudioConfig) => {
		setAmbientAudioConfig(next);
		saveAmbientAudioConfig(next);
	}, []);
	const handleSetSongAsAmbience = useCallback((trackId: string) => {
		const rec = trackRecordsRef.current[trackId];
		const entry = audioEntriesRef.current.find((e) => e.id === trackId);
		const title = rec?.title || entry?.name.replace(/\.[^.]+$/, "") || "Song";
		const next: AmbientAudioConfig = {
			...ambientAudioConfigRef.current,
			enabled: true,
			trackId
		};
		setAmbientAudioConfig(next);
		saveAmbientAudioConfig(next);
		const isBookNow = Boolean(currentTrackIdRef.current && trackRecordsRef.current[currentTrackIdRef.current]?.isAudiobook);
		if (next.playMode === "always" || next.playMode === "with-audiobook" && isBookNow && isPlaying) showToast(`Playing "${title}" as background ambience`);
		else if (next.playMode === "with-audiobook") showToast(`Ambience set: "${title}" — plays whenever an audiobook plays`);
		else showToast(`Ambience set: "${title}"`);
	}, [isPlaying, showToast]);
	useEffect(() => {
		if (!ambientAudioRef.current) ambientAudioRef.current = new Audio();
		const amb = ambientAudioRef.current;
		const onAmbPlay = () => setIsAmbientPlaying(true);
		const onAmbPause = () => setIsAmbientPlaying(false);
		const onAmbEnded = () => {
			if (!amb.loop) setIsAmbientPlaying(false);
		};
		amb.addEventListener("play", onAmbPlay);
		amb.addEventListener("pause", onAmbPause);
		amb.addEventListener("ended", onAmbEnded);
		return () => {
			amb.removeEventListener("play", onAmbPlay);
			amb.removeEventListener("pause", onAmbPause);
			amb.removeEventListener("ended", onAmbEnded);
		};
	}, []);
	useEffect(() => {
		return () => {
			if (ambientAudioRef.current) {
				ambientAudioRef.current.pause();
				ambientAudioRef.current.removeAttribute("src");
			}
			if (ambientObjectUrlRef.current) {
				URL.revokeObjectURL(ambientObjectUrlRef.current);
				ambientObjectUrlRef.current = null;
			}
		};
	}, []);
	const isCurrentTrackAudiobook = Boolean(currentTrackId && trackRecords[currentTrackId]?.isAudiobook);
	const shouldAmbientPlay = Boolean(ambientAudioConfig.enabled && ambientAudioConfig.trackId && (ambientAudioConfig.playMode === "always" || ambientAudioConfig.playMode === "while-playing" && isPlaying || ambientAudioConfig.playMode === "with-audiobook" && isPlaying && isCurrentTrackAudiobook));
	useEffect(() => {
		const amb = ambientAudioRef.current;
		if (!amb) return;
		amb.volume = Math.min(1, Math.max(0, ambientAudioConfig.volume));
		amb.loop = ambientAudioConfig.loop;
		amb.playbackRate = ambientAudioConfig.playbackRate;
		if ("preservesPitch" in amb) amb.preservesPitch = true;
	}, [
		ambientAudioConfig.volume,
		ambientAudioConfig.loop,
		ambientAudioConfig.playbackRate
	]);
	useEffect(() => {
		let cancelled = false;
		if (!ambientAudioRef.current) ambientAudioRef.current = new Audio();
		const amb = ambientAudioRef.current;
		const targetId = ambientAudioConfig.trackId;
		if (!targetId) {
			if (!amb.paused) amb.pause();
			if (ambientLoadedTrackIdRef.current) {
				amb.removeAttribute("src");
				amb.load();
				ambientLoadedTrackIdRef.current = null;
			}
			if (ambientObjectUrlRef.current) {
				URL.revokeObjectURL(ambientObjectUrlRef.current);
				ambientObjectUrlRef.current = null;
			}
			setIsAmbientPlaying(false);
			return;
		}
		const syncPlayState = () => {
			if (cancelled) return;
			amb.volume = Math.min(1, Math.max(0, ambientAudioConfigRef.current.volume));
			amb.loop = ambientAudioConfigRef.current.loop;
			amb.playbackRate = ambientAudioConfigRef.current.playbackRate;
			if (shouldAmbientPlay) {
				if (amb.paused && amb.src) amb.play().catch(() => {
					if (!cancelled) setIsAmbientPlaying(false);
				});
			} else if (!amb.paused) amb.pause();
		};
		if (ambientLoadedTrackIdRef.current === targetId && amb.src) {
			syncPlayState();
			return () => {
				cancelled = true;
			};
		}
		const match = audioEntries.find((e) => e.id === targetId);
		if (!match) {
			if (!amb.paused) amb.pause();
			return () => {
				cancelled = true;
			};
		}
		const applySrcAndSync = (srcUrl: string, revokePrev: boolean) => {
			if (cancelled) return;
			if (revokePrev && ambientObjectUrlRef.current && ambientObjectUrlRef.current !== srcUrl) {
				URL.revokeObjectURL(ambientObjectUrlRef.current);
				ambientObjectUrlRef.current = srcUrl;
			} else if (!revokePrev && ambientObjectUrlRef.current) {
				URL.revokeObjectURL(ambientObjectUrlRef.current);
				ambientObjectUrlRef.current = null;
			}
			ambientLoadedTrackIdRef.current = targetId;
			amb.src = srcUrl;
			amb.load();
			syncPlayState();
		};
		if (shouldPreferUniversalAudioDecode(match)) prepareUniversalAudioPlayback(match).then((decoded) => {
			if (cancelled) return;
			const url = URL.createObjectURL(decoded.blob);
			applySrcAndSync(url, true);
		}).catch(() => {
			if (!cancelled) setIsAmbientPlaying(false);
		});
		else if (match.nativeUrl) applySrcAndSync(match.nativeUrl, false);
		else if (match.file) applySrcAndSync(URL.createObjectURL(match.file), true);
		else resolveEntryFile(match).then((file) => {
			if (!file || cancelled) return;
			const url = URL.createObjectURL(file);
			applySrcAndSync(url, true);
		});
		return () => {
			cancelled = true;
		};
	}, [
		ambientAudioConfig.trackId,
		audioEntries,
		shouldAmbientPlay
	]);
	const handleDeleteWallpaper = async (id: string) => {
		await deleteWallpaper(id);
		setWallpapers((prev) => prev.filter((w) => w.id !== id));
		setWallpaperFolders((prev) => {
			const changed = prev.some((f) => f.wallpaperIds.includes(id));
			if (!changed) return prev;
			const next = prev.map((f) => ({ ...f, wallpaperIds: f.wallpaperIds.filter((wid) => wid !== id) }));
			wallpaperFoldersRef.current = next;
			saveWallpaperFolders(next);
			return next;
		});
		if (wallpaperConfig.activeWallpaperId === id) {
			const next = {
				...wallpaperConfig,
				activeWallpaperId: null
			};
			setWallpaperConfig(next);
			await saveWallpaperConfig(next);
		}
	};
	const handleCreateFolder = async (parentPath: string, name: string) => {
		const clean = name.replace(/[\\/]/g, "").trim();
		if (!clean) return;
		const fullPath = parentPath ? `${parentPath}/${clean}` : clean;
		if (rootHandle && !needsReconnect) {
			if (await createSubfolderInHandle(rootHandle, parentPath, clean)) {
				await syncLiveDirectory();
				showToast(`Created folder "${clean}"`);
				return;
			}
		} else if (nativeStorageConnected && isNativeAndroidStorageAvailable()) {
			if (await createNativeFolder(parentPath, clean)) {
				await syncLiveDirectory();
				showToast(`Created folder "${clean}"`);
				return;
			}
		}
		setFolders((prev) => Array.from(new Set([...prev, fullPath])).sort());
		showToast(`Created folder "${clean}"`);
	};
	const handleUploadToFolder = async (folderPath: string, files: FileList, options?: { allowVideos?: boolean }) => {
		requestPersistentStorage();
		const allowVideos = options?.allowVideos !== false;
		const cleanTarget = folderPath && folderPath !== "Internal Storage" ? folderPath : "";
		const fileArr = allowVideos ? Array.from(files) : Array.from(files).filter((f) => categorizeFile(f.name, f.type) !== "video");
		if (fileArr.length === 0) {
			showToast("Videos are skipped in folder uploads — add videos manually in the Videos tab");
			return;
		}
		const hasVideoUpload = fileArr.some((f) => categorizeFile(f.name, f.type) === "video");
		for (const f of fileArr) if (f.lastModified > 0) preservedOriginalDatesRef.current[f.name] = f.lastModified;
		if (rootHandle && !needsReconnect && !hasVideoUpload) {
			const count = await writeUploadedFilesToDirectory(rootHandle, cleanTarget, fileArr);
			if (count > 0) {
				await syncLiveDirectory();
				showToast(`Saved ${count} file(s) inside "${cleanTarget || rootHandle.name}"`);
				return;
			}
		}
		const { entries: patchedEntries, folders: newFolders, fallbackRecords } = await fileListToEntriesAsync(fileArr, cleanTarget);
		await saveFallbackFilesBatch(fallbackRecords);
		const now = Date.now();
		const newAudioRecs: Record<string, TrackRecord> = {};
		for (const e of patchedEntries) if (e.category === "audio" && !trackRecordsRef.current[e.id]) {
			const origDate = e.lastModified > 0 ? e.lastModified : now;
			const rec: TrackRecord = {
				id: e.id,
				title: e.name.replace(/\.[^.]+$/, ""),
				artist: "<unknown>",
				album: e.folderPath.split("/").pop() || "",
				genre: "",
				duration: 0,
				playCount: 0,
				lastPlayedAt: 0,
				addedAt: origDate,
				originalFileDate: origDate,
				importedAt: now,
				isFavorite: false
			};
			saveTrackRecord(rec);
			newAudioRecs[e.id] = rec;
		}
		if (Object.keys(newAudioRecs).length > 0) {
			trackRecordsRef.current = {
				...trackRecordsRef.current,
				...newAudioRecs
			};
			setTrackRecords((prev) => ({
				...prev,
				...newAudioRecs
			}));
		}
		setEntries((prev) => {
			const map = new Map(prev.map((p) => [p.id, p]));
			for (const e of patchedEntries) map.set(e.id, e);
			return Array.from(map.values()).sort((a, b) => {
				const fCmp = compareFolderPaths(a.folderPath, b.folderPath);
				if (fCmp !== 0) return fCmp;
				return compareNatural(a.name, b.name);
			});
		});
		if (newFolders.length > 0) setFolders((prev) => Array.from(new Set([...prev, ...newFolders])).sort(compareFolderPaths));
		showToast(`Saved ${patchedEntries.length} file(s) inside "${cleanTarget || "Internal Storage"}"`);
		inspectAndLevelUploadedAudio(patchedEntries);
	};
	const handleSetTracksAudiobook = useCallback(async (trackIds: string[], isAudiobook: boolean) => {
		if (trackIds.length === 0) return;
		const now = Date.now();
		const updatedMap: Record<string, TrackRecord> = {};
		for (const id of trackIds) {
			const entry = audioEntriesRef.current.find((e) => e.id === id);
			const existing = trackRecordsRef.current[id];
			const updated: TrackRecord = {
				...existing,
				id,
				title: existing?.title || entry?.name.replace(/\.[^.]+$/, "") || "Track",
				artist: existing?.artist || "<unknown>",
				album: existing?.album || entry?.folderPath.split("/").pop() || "",
				genre: existing?.genre || "",
				duration: existing?.duration || 0,
				playCount: existing?.playCount || 0,
				lastPlayedAt: existing?.lastPlayedAt || 0,
				addedAt: existing?.addedAt || entry?.lastModified || now,
				isFavorite: existing?.isFavorite || false,
				isAudiobook
			};
			updatedMap[id] = updated;
			await saveTrackRecord(updated);
		}
		trackRecordsRef.current = {
			...trackRecordsRef.current,
			...updatedMap
		};
		setTrackRecords((prev) => ({
			...prev,
			...updatedMap
		}));
		showToast(isAudiobook ? `Moved ${trackIds.length} ${trackIds.length === 1 ? "track" : "tracks"} to Audiobooks` : `Moved ${trackIds.length} ${trackIds.length === 1 ? "audiobook" : "audiobooks"} back to Songs`);
	}, [showToast]);
	const handleSweepLongTracksToAudiobooks = useCallback(async (minsOverride?: number, silentWhenEmpty = false): Promise<number> => {
		const targetMins = minsOverride !== undefined ? minsOverride : autoAudiobookMinRef.current;
		if (targetMins <= 0) {
			if (!silentWhenEmpty) showToast("Set an auto-audiobook minute threshold first (e.g. 40m or 50m)");
			return 0;
		}
		const thresholdSec = targetMins * 60;
		const matchingIds: string[] = [];
		for (const entry of audioEntriesRef.current) {
			const existing = trackRecordsRef.current[entry.id];
			if (existing?.isAudiobook) continue;
			const dur = existing?.duration || entry.durationSec || 0;
			const ext = entry.extension.toLowerCase();
			if (dur >= thresholdSec || ext === "m4b" || ext === "aax") {
				matchingIds.push(entry.id);
			}
		}
		if (matchingIds.length === 0) {
			if (!silentWhenEmpty) showToast(`No songs found at or above ${targetMins} min`);
			return 0;
		}
		const now = Date.now();
		const updatedMap: Record<string, TrackRecord> = {};
		for (const id of matchingIds) {
			const entry = audioEntriesRef.current.find((e) => e.id === id);
			const existing = trackRecordsRef.current[id];
			const updated: TrackRecord = {
				...existing,
				id,
				title: existing?.title || entry?.name.replace(/\.[^.]+$/, "") || "Audiobook",
				artist: existing?.artist || "<unknown>",
				album: existing?.album || entry?.folderPath.split("/").pop() || "",
				genre: existing?.genre || "",
				duration: existing?.duration || 0,
				playCount: existing?.playCount || 0,
				lastPlayedAt: existing?.lastPlayedAt || 0,
				addedAt: existing?.addedAt || entry?.lastModified || now,
				isFavorite: existing?.isFavorite || false,
				isAudiobook: true
			};
			updatedMap[id] = updated;
			await saveTrackRecord(updated);
		}
		trackRecordsRef.current = {
			...trackRecordsRef.current,
			...updatedMap
		};
		setTrackRecords((prev) => ({
			...prev,
			...updatedMap
		}));
		showToast(`Moved ${matchingIds.length} ${matchingIds.length === 1 ? "track" : "tracks"} (${targetMins}+ min) to Audiobooks`);
		return matchingIds.length;
	}, [showToast]);
	const handleChangeAutoAudiobookMin = useCallback((mins: number) => {
		const safeMins = Math.max(0, Math.min(300, Math.round(mins)));
		setAutoAudiobookMinMinutes(safeMins);
		autoAudiobookMinRef.current = safeMins;
		try {
			localStorage.setItem("symphony_auto_audiobook_min_v1", String(safeMins));
		} catch {}
		if (safeMins === 0) {
			showToast("Auto-audiobooks off (manual only)");
			return;
		}
		void handleSweepLongTracksToAudiobooks(safeMins, true).then((moved) => {
			if (moved === 0) showToast(`Auto-audiobooks set to ${safeMins}+ min`);
		});
	}, [handleSweepLongTracksToAudiobooks, showToast]);
	const handleUploadAudioFromWorkspace = async (files: FileList, targetFolder?: string, options?: { allowVideos?: boolean; markAsAudiobook?: boolean }) => {
		const allowVideos = Boolean(options?.allowVideos);
		const markAsAudiobook = Boolean(options?.markAsAudiobook);
		const cleanTarget = targetFolder && targetFolder !== "Internal Storage" ? targetFolder : "";
		const fileArr = allowVideos ? Array.from(files) : Array.from(files).filter((f) => categorizeFile(f.name, f.type) !== "video");
		if (fileArr.length === 0) {
			showToast("Only songs are added here — add videos manually in the Videos tab");
			return;
		}
		const hasVideoUpload = fileArr.some((f) => categorizeFile(f.name, f.type) === "video");
		for (const f of fileArr) if (f.lastModified > 0) preservedOriginalDatesRef.current[f.name] = f.lastModified;
		if (rootHandle && !needsReconnect && !hasVideoUpload) {
			const count = await writeUploadedFilesToDirectory(rootHandle, cleanTarget, fileArr);
			if (count > 0) {
				await syncLiveDirectory();
				const uploadedNames = new Set(fileArr.map((f) => f.name));
				const matchedEntries = entriesRef.current.filter((e) => e.category === "audio" && uploadedNames.has(e.name) && (!cleanTarget || e.folderPath === cleanTarget || e.folderPath.endsWith(`/${cleanTarget}`)));
				if (markAsAudiobook && matchedEntries.length > 0) {
					await handleSetTracksAudiobook(matchedEntries.map((e) => e.id), true);
					return;
				}
				showToast(cleanTarget ? `Uploaded ${count} file(s) inside "${cleanTarget}"` : `Uploaded ${count} file(s) — keeping folders, dates & art`);
				if (matchedEntries.length > 0) await inspectAndLevelUploadedAudio(matchedEntries);
				return;
			}
		}
		await handlePickMultipleFiles(files, cleanTarget || undefined, {
			allowVideos,
			markAsAudiobook
		});
	};
	const handleChangeAudiobookSpeed = (speed: number) => {
		setAudiobookSpeed(speed);
		try {
			localStorage.setItem("symphony_audiobook_speed_v1", String(speed));
		} catch {}
		showToast(`Audiobook speed: ${speed}×`);
	};
	const handleResetAudiobookProgress = async (trackId: string) => {
		const existing = trackRecordsRef.current[trackId];
		const entry = audioEntriesRef.current.find((e) => e.id === trackId);
		const updated: TrackRecord = {
			...existing,
			id: trackId,
			title: existing?.title || entry?.name.replace(/\.[^.]+$/, "") || "Audiobook",
			artist: existing?.artist || "<unknown>",
			album: existing?.album || entry?.folderPath.split("/").pop() || "",
			genre: existing?.genre || "",
			duration: existing?.duration || 0,
			playCount: existing?.playCount || 0,
			lastPlayedAt: existing?.lastPlayedAt || 0,
			addedAt: existing?.addedAt || entry?.lastModified || Date.now(),
			isFavorite: existing?.isFavorite || false,
			resumePositionSec: 0,
			completed: false,
			bookmarks: existing?.bookmarks
		};
		await saveTrackRecord(updated);
		setTrackRecords((prev) => ({
			...prev,
			[trackId]: updated
		}));
		if (currentTrackId === trackId && audioRef.current) {
			audioRef.current.currentTime = 0;
			setCurrentTime(0);
		}
		showToast("Reset audiobook progress");
	};
	const handleAddAudiobookBookmark = async (trackId: string, timeSec: number, label?: string) => {
		const existing = trackRecordsRef.current[trackId];
		const entry = audioEntriesRef.current.find((e) => e.id === trackId);
		const prevBookmarks = Array.isArray(existing?.bookmarks) ? existing.bookmarks : [];
		const safeTime = Math.max(0, Math.floor(timeSec));
		const nextBookmarks = [{
			id: `abm:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
			timeSec: safeTime,
			label: label?.trim() || `Bookmark #${prevBookmarks.length + 1}`,
			createdAt: Date.now()
		}, ...prevBookmarks].sort((a, b) => a.timeSec - b.timeSec);
		const updated: TrackRecord = {
			...existing,
			id: trackId,
			title: existing?.title || entry?.name.replace(/\.[^.]+$/, "") || "Audiobook",
			artist: existing?.artist || "<unknown>",
			album: existing?.album || entry?.folderPath.split("/").pop() || "",
			genre: existing?.genre || "",
			duration: existing?.duration || 0,
			playCount: existing?.playCount || 0,
			lastPlayedAt: existing?.lastPlayedAt || 0,
			addedAt: existing?.addedAt || entry?.lastModified || Date.now(),
			isFavorite: existing?.isFavorite || false,
			resumePositionSec: existing?.resumePositionSec || 0,
			completed: existing?.completed || false,
			bookmarks: nextBookmarks
		};
		await saveTrackRecord(updated);
		setTrackRecords((prev) => ({
			...prev,
			[trackId]: updated
		}));
		showToast(`Saved audiobook bookmark`);
	};
	const handleDeleteAudiobookBookmark = async (trackId: string, bookmarkId: string) => {
		const existing = trackRecordsRef.current[trackId];
		if (!existing || !Array.isArray(existing.bookmarks)) return;
		const nextBookmarks = existing.bookmarks.filter((b) => b.id !== bookmarkId);
		const updated: TrackRecord = {
			...existing,
			bookmarks: nextBookmarks
		};
		await saveTrackRecord(updated);
		setTrackRecords((prev) => ({
			...prev,
			[trackId]: updated
		}));
	};
	const handleRenameFile = async (entry: FileEntry, newName: string) => {
		const clean = newName.replace(/[\\/]/g, "").trim();
		if (!clean || clean === entry.name) return;
		if (entry.handle && entry.parentHandle) {
			if (await renameEntryInHandle(entry, clean)) {
				await syncLiveDirectory();
				showToast(`Renamed to "${clean}"`);
				return;
			}
		} else if (entry.nativePath && isNativeAndroidStorageAvailable()) {
			if (await renameNativeFile(entry.nativePath, clean)) {
				await syncLiveDirectory();
				showToast(`Renamed to "${clean}"`);
				return;
			}
		}
		setEntries((prev) => prev.map((e) => e.id === entry.id ? {
			...e,
			name: clean,
			relativePath: e.folderPath ? `${e.folderPath}/${clean}` : clean
		} : e));
		showToast(`Renamed to "${clean}"`);
	};
	const handleDeleteFile = async (entry: FileEntry) => {
		let deletedFromPhone = false;
		if (entry.handle && entry.parentHandle) deletedFromPhone = await deleteEntryFromHandle(entry);
		else if (entry.nativePath && isNativeAndroidStorageAvailable()) deletedFromPhone = await deleteNativeFile(entry.nativePath);
		setEntries((prev) => prev.filter((e) => e.id !== entry.id));
		purgeDeletedIds([entry.id]);
		setReconciledDeletionsCount((c) => c + 1);
		if (deletedFromPhone) {
			await syncLiveDirectory();
			showToast(`THE RECONING OF ALL THINGS: deleted "${entry.name}" from phone & player`);
		} else showToast(`Deleted "${entry.name}" from player`);
	};
	const handleDeleteFiles = async (entriesToDelete: FileEntry[]) => {
		if (entriesToDelete.length === 0) return;
		if (entriesToDelete.length === 1) {
			await handleDeleteFile(entriesToDelete[0]);
			return;
		}
		let anyDeletedFromPhone = false;
		const deletedIds: string[] = [];
		for (const entry of entriesToDelete) {
			let deletedFromPhone = false;
			if (entry.handle && entry.parentHandle) deletedFromPhone = await deleteEntryFromHandle(entry);
			else if (entry.nativePath && isNativeAndroidStorageAvailable()) deletedFromPhone = await deleteNativeFile(entry.nativePath);
			if (deletedFromPhone) anyDeletedFromPhone = true;
			deletedIds.push(entry.id);
		}
		const deletedSet = new Set(deletedIds);
		setEntries((prev) => prev.filter((e) => !deletedSet.has(e.id)));
		purgeDeletedIds(deletedIds);
		setReconciledDeletionsCount((c) => c + deletedIds.length);
		if (anyDeletedFromPhone) await syncLiveDirectory();
		showToast(`Deleted ${deletedIds.length} items`);
	};
	const handleGenerateUniverseAiImage = async (themeId: PdfThemeId, customPrompt?: string) => {
		const preset = PDF_THEME_PRESETS[themeId];
		setGeneratingThemeId(themeId);
		setAiError(null);
		try {
			const res = await fetch("/api/universe-image", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					themeId,
					label: preset.label,
					prompt: customPrompt || preset.aiPrompt,
					aspectRatio: "16:9"
				})
			});
			const data = await res.json();
			if (!res.ok || !data.imageDataUrl) throw new Error(data.error || `Server error (${res.status})`);
			const next = await saveUniverseImage(themeId, data.imageDataUrl);
			setUniverseImages(next);
			showToast(`Generated ${preset.label} AI backdrop`);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Unable to generate AI universe image.";
			setAiError(msg);
			showToast(msg);
		} finally {
			setGeneratingThemeId(null);
		}
	};
	const handleClearUniverseAiImage = (themeId: PdfThemeId) => {
		deleteUniverseImage(themeId).then((next) => {
			setUniverseImages(next);
			showToast("Restored procedural universe backdrop");
		});
	};
	const currentAudioMeta = currentTrackId ? trackMetaMap[currentTrackId] : null;
	const navItems: Array<{ id: WorkspaceTab; label: string; icon: ReactNode }> = [
		{
			id: "audio",
			label: "Audio",
			icon: <Music className="h-5 w-5" />
		},
		{
			id: "pdf",
			label: "PDFs",
			icon: <FileText className="h-5 w-5" />
		},
		{
			id: "files",
			label: "Files",
			icon: <HardDrive className="h-5 w-5" />
		},
		{
			id: "wallpapers",
			label: "Wallpapers",
			icon: <Wallpaper className="h-5 w-5" />
		}
	];
	const isWallpaperVisible = Boolean(effectiveBackgroundWallpaper) && wallpaperConfig.scope !== "off" && (wallpaperConfig.scope === "global" || wallpaperConfig.scope === "audio" && workspace === "audio" || wallpaperConfig.scope === "pdf" && workspace === "pdf");
	const visibleWallpaperPalette = isWallpaperVisible ? wallpaperPalette : null;
	return <div className="relative flex h-dvh w-full overflow-hidden bg-[#09090b] text-zinc-100">
  <WallpaperLayer wallpaper={effectiveBackgroundWallpaper} config={wallpaperConfig} activeWorkspace={workspace} />
  {isPcDimension && <aside className={`relative z-20 flex w-60 shrink-0 flex-col justify-between border-r border-zinc-800/70 p-4 transition-colors duration-300 ${visibleWallpaperPalette ? "" : isWallpaperVisible ? "bg-black/65" : "bg-[#09090b]"}`} style={visibleWallpaperPalette ? {
					backgroundColor: visibleWallpaperPalette.navBg,
					borderColor: visibleWallpaperPalette.subtleBorder
				} : undefined}>
    <div className="space-y-6">
      <div className="px-2 pt-1">
        <span className="font-display text-xl font-bold tracking-tight text-white">Fang of Justice</span>
      </div>
      <nav className="space-y-1">
        {navItems.map((item) => {
							const active = workspace === item.id;
							return <button key={item.id} type="button" onClick={() => setWorkspace(item.id)} className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${active ? visibleWallpaperPalette ? "text-white" : "bg-violet-600/20 text-white" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"}`} style={active && visibleWallpaperPalette ? { backgroundColor: visibleWallpaperPalette.accentSoftBg } : undefined}>
          <span className={active && !visibleWallpaperPalette ? "text-violet-400" : ""} style={active && visibleWallpaperPalette ? { color: visibleWallpaperPalette.accentLight } : undefined}>
            {item.icon}
          </span>
          <span>
            {item.label}
          </span>
        </button>;
						})}
      </nav>
    </div>
    <div className="space-y-2 border-t border-zinc-800/80 pt-4">
      {needsReconnect && rootHandle && <button type="button" onClick={() => void handleReconnectSavedFolder()} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-amber-300 px-3 text-xs font-semibold text-zinc-950 hover:bg-amber-200">
        <FolderOpen className="h-4 w-4" />
        <span>
          Reconnect "
          {rootHandle.name}
          "
        </span>
      </button>}
      <button type="button" onClick={() => setLayoutMode(layoutMode === "auto" ? "android" : layoutMode === "android" ? "pc" : "auto")} title="Switch between Auto, PC, and Android dimensions" className="flex min-h-[42px] w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-900">
        <span className="flex items-center gap-2">
          {isPcDimension ? <Monitor className="h-4 w-4 text-violet-400" /> : <Smartphone className="h-4 w-4 text-violet-400" />}
          <span>Dimension</span>
        </span>
        <span className="font-mono text-[11px] text-zinc-400">
          {layoutMode === "auto" ? "Auto (PC)" : layoutMode === "pc" ? "PC" : "Android"}
        </span>
      </button>
      <button type="button" onClick={handleOpenGestureSecurity} className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-900">
        <span className="flex items-center gap-2">
          {isGestureLockActive && !isSecurityUnlocked ? <Lock className="h-4 w-4 text-amber-300" /> : <ShieldCheck className="h-4 w-4 text-emerald-400" />}
          <span>Gesture Security</span>
        </span>
        <span className="font-mono text-[11px] text-amber-300">
          {isGestureLockActive ? isSecurityUnlocked ? "Unlocked" : "Locked" : "Off"}
        </span>
      </button>
      <button type="button" onClick={() => void handleExportStandaloneHtml()} className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-cyan-500/30 bg-cyan-950/20 px-3 text-xs font-medium text-cyan-200 hover:bg-cyan-950/35">
        <span className="flex items-center gap-2">
          <FileCode2 className="h-4 w-4 text-cyan-300" />
          <span>Export Standalone HTML</span>
        </span>
      </button>
      <button type="button" onClick={() => setPermissionsOpen(true)} className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-900">
        <span className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-amber-300" />
          <span>Storage & Permissions</span>
        </span>
        <span className="font-mono text-[11px] text-zinc-400">
          {entries.length}
        </span>
      </button>
      <PWAInstallButton variant="compact" />
    </div>
  </aside>}
  <main className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
    {!isPcDimension && needsReconnect && rootHandle && <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-950/50 px-4 py-2 backdrop-blur-md">
      <p className="truncate text-xs text-amber-200">
        Tap to resume real-time access to "
        {rootHandle.name}
        "
      </p>
      <button type="button" onClick={() => void handleReconnectSavedFolder()} className="min-h-[36px] shrink-0 rounded-lg bg-amber-300 px-3 text-xs font-semibold text-zinc-950">Reconnect</button>
    </div>}
    <div className="min-h-0 flex-1 overflow-hidden">
      {workspace === "audio" && <AudioWorkspace key={`audio-${restoreRevision}`} audioEntries={audioEntries} folders={folders} folderPrefs={folderPrefs} onTogglePinFolder={handleTogglePinFolder} onToggleExcludeFolder={handleToggleExcludeFolder} onOpenBackupRestore={handleOpenBackupRestore} trackMetaMap={trackMetaMap} playlists={playlists} activePlaylistId={activePlaylistId} wallpaperFolders={wallpaperFolders} onRotateWallpaperNow={() => handleRotateWallpaperNow()} queueIds={queueIds} currentTrackId={currentTrackId} isPlaying={isPlaying} currentTime={currentTime} duration={duration} shuffle={shuffle} repeatMode={repeatMode} volume={volume} hasLiveFolder={Boolean(rootHandle) || nativeStorageConnected} wallpaperActive={isWallpaperVisible} wallpaperPalette={visibleWallpaperPalette} deviceDimension={deviceDimension} deviceLayoutMode={layoutMode} onChangeDeviceLayoutMode={setLayoutMode} onOpenPermissions={() => setPermissionsOpen(true)} onScanPhoneSongs={handleScanPhoneSongs} onScanFallbackDirectory={handlePickFallbackDirectory} scanningPhone={syncing} libraryHydrating={libraryHydrating} onRescanOriginalMetadata={handleRescanOriginalArtAndDates} onPlayTrack={(id, listIds, options) => void playTrackById(id, listIds, options)} onTogglePlayPause={handleTogglePlayPause} onPrevTrack={handlePrevTrack} onNextTrack={handleNextTrack} onSeek={handleSeek} audiobookSpeed={audiobookSpeed} onChangeAudiobookSpeed={handleChangeAudiobookSpeed} onResetAudiobookProgress={(id) => void handleResetAudiobookProgress(id)} onAddAudiobookBookmark={(id, sec, label) => void handleAddAudiobookBookmark(id, sec, label)} onDeleteAudiobookBookmark={(id, bId) => void handleDeleteAudiobookBookmark(id, bId)} onUploadAudioFiles={handleUploadAudioFromWorkspace} onSetTracksAudiobook={handleSetTracksAudiobook} wallpaperConfig={wallpaperConfig} onUpdateWallpaperConfig={handleUpdateWallpaperConfig} onSetSongAsBackground={handleSetSongAsBackground} onToggleShuffle={() => setShuffle((s) => !s)} onCycleRepeat={() => setRepeatMode((m) => m === "off" ? "all" : m === "all" ? "one" : "off")} onChangeVolume={handleVolumeChange} onToggleFavorite={(id) => void handleToggleFavorite(id)} onAddToQueue={(id, playNext) => {
									setQueueIds((prev) => {
										const filtered = prev.filter((x) => x !== id);
										if (playNext && currentTrackId) {
											const idx = filtered.indexOf(currentTrackId);
											if (idx >= 0) {
												const copy = [...filtered];
												copy.splice(idx + 1, 0, id);
												return copy;
											}
										}
										return [...filtered, id];
									});
									showToast(playNext ? "Queued to play next" : "Added to queue");
								}} onAddTracksToQueue={(ids) => {
									if (ids.length === 0) return;
									setQueueIds((prev) => {
										const existing = new Set(prev);
										const added = ids.filter((id) => !existing.has(id));
										return [...prev, ...added];
									});
									showToast(`Added ${ids.length} track(s) to queue`);
								}} onRemoveFromQueue={(idx) => setQueueIds((prev) => prev.filter((_, i) => i !== idx))} onMoveQueueItem={(from, to) => setQueueIds((prev) => {
									const copy = [...prev];
									const [item] = copy.splice(from, 1);
									copy.splice(to, 0, item);
									return copy;
								})} onClearQueue={() => setQueueIds([])} onOpenArtworkEditor={(entry) => setArtworkEntry(entry)} onSaveTrackLyrics={(id, lyrics) => handleSaveTrackMetadata(id, { lyrics })} autoAudiobookMinMinutes={autoAudiobookMinMinutes} onChangeAutoAudiobookMin={handleChangeAutoAudiobookMin} onSweepLongTracksToAudiobooks={(mins) => void handleSweepLongTracksToAudiobooks(mins)} onCreatePlaylist={(name, options) => {
									const pl: Playlist = {
										id: `pl:${Date.now()}`,
										name,
										trackIds: [],
										createdAt: Date.now(),
										isAudiobookPlaylist: options?.isAudiobookPlaylist
									};
									savePlaylist(pl);
									setPlaylists((prev) => [...prev, pl]);
									showToast(options?.isAudiobookPlaylist ? `Created audiobook playlist "${name}"` : `Created playlist "${name}"`);
								}} onCreatePlaylistWithTracks={(name, ids, options) => {
									const uniqueIds = Array.from(new Set(ids));
									const isBookPl = options?.isAudiobookPlaylist ?? (uniqueIds.length > 0 && uniqueIds.every((id) => Boolean(trackRecordsRef.current[id]?.isAudiobook)));
									const pl: Playlist = {
										id: `pl:${Date.now()}`,
										name,
										trackIds: uniqueIds,
										createdAt: Date.now(),
										isAudiobookPlaylist: isBookPl || undefined
									};
									savePlaylist(pl);
									setPlaylists((prev) => [...prev, pl]);
									showToast(`Created ${isBookPl ? "audiobook playlist " : ""}"${name}" with ${pl.trackIds.length} ${pl.trackIds.length === 1 ? "track" : "tracks"}`);
								}} onAddTrackToPlaylist={(playlistId, trackId) => {
									setPlaylists((prev) => prev.map((pl) => {
										if (pl.id !== playlistId || pl.trackIds.includes(trackId)) return pl;
										const updated = {
											...pl,
											trackIds: [...pl.trackIds, trackId]
										};
										savePlaylist(updated);
										return updated;
									}));
									showToast("Added to playlist");
								}} onAddTracksToPlaylist={(playlistId, trackIds) => {
									if (trackIds.length === 0) return;
									setPlaylists((prev) => prev.map((pl) => {
										if (pl.id !== playlistId) return pl;
										const merged = Array.from(/* @__PURE__ */ new Set([...pl.trackIds, ...trackIds]));
										const updated = {
											...pl,
											trackIds: merged
										};
										savePlaylist(updated);
										return updated;
									}));
									showToast(`Added ${trackIds.length} track(s) to playlist`);
								}} onRemoveTrackFromPlaylist={(playlistId, trackId) => {
									setPlaylists((prev) => prev.map((pl) => {
										if (pl.id !== playlistId) return pl;
										const updated = {
											...pl,
											trackIds: pl.trackIds.filter((id) => id !== trackId)
										};
										savePlaylist(updated);
										return updated;
									}));
								}} onDeletePlaylist={(id) => {
									deletePlaylist(id);
									setPlaylists((prev) => prev.filter((p) => p.id !== id));
									if (activePlaylistIdRef.current === id) setActivePlaylistId(null);
									const curCfg = wallpaperConfigRef.current;
									const filteredRules = (curCfg.playlistRules || []).filter((r) => r.playlistId !== id);
									if (curCfg.selectedPlaylistId === id || filteredRules.length !== (curCfg.playlistRules || []).length) {
										handleUpdateWallpaperConfig({
											...curCfg,
											selectedPlaylistId: curCfg.selectedPlaylistId === id ? null : curCfg.selectedPlaylistId,
											playlistRules: filteredRules
										});
									}
								}} onSaveSmartPlaylists={(items) => {
									if (items.length === 0) return;
									setPlaylists((prev) => {
										const next = [...prev];
										for (const item of items) {
											const existingIdx = next.findIndex((p) => p.isSmart && p.smartRule?.groupBy === item.smartRule.groupBy && p.smartRule?.value.toLowerCase() === item.smartRule.value.toLowerCase());
											if (existingIdx >= 0) {
												const updated: Playlist = {
													...next[existingIdx],
													name: item.name,
													trackIds: item.trackIds,
													smartRule: item.smartRule
												};
												next[existingIdx] = updated;
												savePlaylist(updated);
											} else {
												const created: Playlist = {
													id: `smart:${item.smartRule.groupBy}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
													name: item.name,
													trackIds: item.trackIds,
													createdAt: Date.now(),
													isSmart: true,
													smartRule: item.smartRule
												};
												next.push(created);
												savePlaylist(created);
											}
										}
										return next;
									});
									showToast(items.length === 1 ? `Saved Smart Playlist "${items[0].name}"` : `Generated ${items.length} Smart Playlists`);
								}} videoEntries={videoEntries} videoMetaMap={videoMetaMap} subtitleEntries={subtitleEntries} lyricEntries={lyricSidecarEntries} pdfEntries={pdfEntries} savedLinks={savedLinks} onOpenWorkspace={(ws) => setWorkspace(ws)} onSaveLink={(item) => {
									setSavedLinks((prev) => {
										const next = prev.some((l) => l.id === item.id) ? prev.map((l) => l.id === item.id ? item : l) : [item, ...prev];
										saveSavedLinks(next);
										return next;
									});
									showToast(`Saved link "${item.title}"`);
								}} onDeleteLink={(id) => {
									setSavedLinks((prev) => {
										const next = prev.filter((l) => l.id !== id);
										saveSavedLinks(next);
										return next;
									});
									showToast("Removed link");
								}} onOpenPdf={handleRequestOpenPdf} onPauseAudio={() => {
									if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
									if (ambientAudioRef.current && !ambientAudioRef.current.paused) ambientAudioRef.current.pause();
									if (ambientAudioConfigRef.current.playMode === "always" && ambientAudioConfigRef.current.enabled) {
										const pausedCfg = {
											...ambientAudioConfigRef.current,
											enabled: false
										};
										setAmbientAudioConfig(pausedCfg);
										saveAmbientAudioConfig(pausedCfg);
									}
								}} ambientAudioConfig={ambientAudioConfig} isAmbientPlaying={isAmbientPlaying} onUpdateAmbientAudioConfig={handleUpdateAmbientAudioConfig} onSetSongAsAmbience={handleSetSongAsAmbience} sleepTimerRemainingSec={sleepTimerRemainingSec} onStartSleepTimer={handleStartSleepTimer} onExtendSleepTimer={handleExtendSleepTimer} onCancelSleepTimer={handleCancelSleepTimer} onClearRecentlyPlayed={() => {
									const updatedEntries: TrackRecord[] = [];
									setTrackRecords((prev) => {
										const next = { ...prev };
										for (const [id, rec] of Object.entries(prev)) if ((rec.lastPlayedAt || 0) > 0) {
											const cleared = {
												...rec,
												lastPlayedAt: 0
											};
											next[id] = cleared;
											updatedEntries.push(cleared);
										}
										return next;
									});
									for (const rec of updatedEntries) saveTrackRecord(rec);
									showToast("Cleared recently played history");
								}} onDeleteFile={handleDeleteFile} onDeleteFiles={handleDeleteFiles} gestureLockEnabled={isGestureLockActive} onOpenGestureSecurity={handleOpenGestureSecurity} onExportStandaloneHtml={() => void handleExportStandaloneHtml()} audioSettings={audioSettings} onUpdateAudioSettings={handleUpdateAudioSettings} onShowToast={showToast} />}
      {workspace === "pdf" && <PdfWorkspace key={`pdf-${restoreRevision}`} pdfEntries={pdfEntries} libraryHydrating={libraryHydrating} pdfStates={pdfStates} activeTheme={activePdfTheme} universeImages={universeImages} generatingThemeId={generatingThemeId} aiError={aiError} savedLinks={savedLinks} voiceReaders={allVoiceReaders} activeVoiceReaderId={activeVoiceReaderId} ttsServerUrl={ttsServerUrl} onSaveTtsServerUrl={(url) => {
									setTtsServerUrl(url);
									saveTtsServerUrl(url);
									showToast(url ? "Saved Cloud TTS Server URL" : "Restored default Cloud TTS Server");
								}} onChangeTheme={(theme) => {
									setActivePdfTheme(theme);
									setAiError(null);
									saveActivePdfTheme(theme);
								}} onGenerateAiImage={handleGenerateUniverseAiImage} onClearAiImage={handleClearUniverseAiImage} onOpenPdf={handleRequestOpenPdf} onToggleStar={(id) => {
									const targetEntry = pdfEntries.find((e) => e.id === id);
									setPdfStates((prev) => {
										const curr = prev[id];
										const next = {
											...curr,
											id,
											starred: !((curr === null || curr === undefined ? undefined : curr.starred) || false),
											lastOpenedAt: (curr === null || curr === undefined ? undefined : curr.lastOpenedAt) || 0,
											addedAt: (curr === null || curr === undefined ? undefined : curr.addedAt) || (targetEntry === null || targetEntry === undefined ? undefined : targetEntry.lastModified) || Date.now(),
											currentPage: (curr === null || curr === undefined ? undefined : curr.currentPage) || 1,
											totalPages: (curr === null || curr === undefined ? undefined : curr.totalPages) || 0,
											zoom: (curr === null || curr === undefined ? undefined : curr.zoom) || 1
										};
										savePdfState(next);
										return {
											...prev,
											[id]: next
										};
									});
								}} onSavePdfMetadata={(id, updates) => {
									const targetEntry = pdfEntries.find((e) => e.id === id);
									setPdfStates((prev) => {
										const curr = prev[id] || {
											id,
											starred: false,
											lastOpenedAt: 0,
											addedAt: (targetEntry === null || targetEntry === undefined ? undefined : targetEntry.lastModified) || Date.now(),
											currentPage: 1,
											totalPages: 0,
											zoom: 1
										};
										const next = {
											...curr,
											author: updates.author,
											year: updates.year,
											tags: updates.tags,
											summaryNotes: updates.summaryNotes,
											addedAt: curr.addedAt || (targetEntry === null || targetEntry === undefined ? undefined : targetEntry.lastModified) || Date.now()
										};
										savePdfState(next);
										return {
											...prev,
											[id]: next
										};
									});
									showToast("Saved PDF metadata & tags");
								}} onSaveLink={(item) => {
									setSavedLinks((prev) => {
										const next = prev.some((l) => l.id === item.id) ? prev.map((l) => l.id === item.id ? item : l) : [item, ...prev];
										saveSavedLinks(next);
										return next;
									});
									showToast(`Saved link "${item.title}"`);
								}} onDeleteLink={(id) => {
									setSavedLinks((prev) => {
										const next = prev.filter((l) => l.id !== id);
										saveSavedLinks(next);
										return next;
									});
									showToast("Removed link");
								}} onSelectVoiceReader={(id) => {
									setActiveVoiceReaderId(id);
									saveActiveVoiceReaderId(id);
								}} onSaveCustomVoiceReader={(reader) => {
									const normalized: VoiceReaderProfile = {
										...reader,
										isBuiltIn: false
									};
									const next = [normalized, ...customVoiceReadersRef.current.filter((r) => r.id !== normalized.id)];
									customVoiceReadersRef.current = next;
									setCustomVoiceReaders(next);
									void saveCustomVoiceReaders(next);
									showToast(`Saved AI voice reader "${normalized.name}"`);
								}} onDeleteCustomVoiceReader={(id) => {
									const next = customVoiceReadersRef.current.filter((r) => r.id !== id);
									customVoiceReadersRef.current = next;
									setCustomVoiceReaders(next);
									void saveCustomVoiceReaders(next);
									if (activeVoiceReaderId === id) {
										setActiveVoiceReaderId("builtin:kore-audiobook");
										void saveActiveVoiceReaderId("builtin:kore-audiobook");
									}
								}} onImportPdfFiles={handlePickMultipleFiles} onOpenPermissions={() => setPermissionsOpen(true)} onDeleteFile={handleDeleteFile} wallpaperActive={isWallpaperVisible} gestureLockEnabled={isGestureLockActive} lockPdfReader={gestureLockSettings.lockPdfReader} isSecurityUnlocked={isSecurityUnlocked} onOpenSecuritySettings={handleOpenGestureSecurity} onLockNow={lockSecurityNow} isPcLayout={isPcDimension} />}
      {workspace === "files" && <FilesWorkspace key={`files-${restoreRevision}`} allEntries={entries} libraryHydrating={libraryHydrating} folders={folders} trackMetaMap={trackMetaMap} videoMetaMap={videoMetaMap} pdfStates={pdfStates} hasLiveFolder={Boolean(rootHandle)} linkedFolderName={(rootHandle === null || rootHandle === undefined ? undefined : rootHandle.name) || null} realTimeSyncEnabled={permissions.realTimeSyncEnabled} syncing={syncing} onOpenPermissions={() => setPermissionsOpen(true)} onManualSync={() => syncLiveDirectory()} onCreateFolder={handleCreateFolder} onUploadToFolder={handleUploadToFolder} onRenameFile={handleRenameFile} onDeleteFile={handleDeleteFile} onDeleteFiles={handleDeleteFiles} onOpenAudio={(entry) => {
									setWorkspace("audio");
									playTrackById(entry.id, audioEntries.map((e) => e.id));
								}} onPlayAudioBatch={(trackIds) => {
									if (trackIds.length === 0) return;
									setWorkspace("audio");
									playTrackById(trackIds[0], trackIds);
								}} onOpenPdf={handleRequestOpenPdf} onSetAsWallpaper={async (entry) => {
									const file = await resolveEntryFile(entry);
									if (file) {
										await handleAddWallpaperFile(file);
										setWorkspace("wallpapers");
									}
								}} onAssignImageToTrack={(imgEntry) => setAssignImageEntry(imgEntry)} wallpaperActive={isWallpaperVisible} wallpaperPalette={visibleWallpaperPalette} gestureLockEnabled={isGestureLockActive} lockSensitiveFolders={gestureLockSettings.lockSensitiveFolders} lockedFolderPaths={gestureLockSettings.lockedFolderPaths} isSecurityUnlocked={isSecurityUnlocked} onRequestUnlockFolder={(folderPath, onUnlocked) => requestSecurityUnlock("Sensitive Folder Locked", `Draw your finger gesture to access "${folderPath}"`, onUnlocked)} onToggleFolderSensitive={handleToggleFolderLock} onOpenSecuritySettings={handleOpenGestureSecurity} onLockNow={lockSecurityNow} isPcLayout={isPcDimension} />}
      {workspace === "wallpapers" && <WallpaperStudio wallpapers={wallpapers} wallpaperFolders={wallpaperFolders} playlists={playlists} activePlaylistId={activePlaylistId} config={wallpaperConfig} deviceMediaFiles={entries} audioEntries={audioEntries} trackMetaMap={trackMetaMap} currentTrackId={currentTrackId} onAddWallpaperFile={handleAddWallpaperFile} onUpdateConfig={handleUpdateWallpaperConfig} onDeleteWallpaper={handleDeleteWallpaper} onCreateFolder={handleCreateWallpaperFolder} onRenameFolder={handleRenameWallpaperFolder} onDeleteFolder={handleDeleteWallpaperFolder} onSetFolderWallpapers={handleSetFolderWallpapers} onToggleWallpaperInFolder={handleToggleWallpaperInFolder} onRotateNow={handleRotateWallpaperNow} />}
    </div>
    {currentAudioMeta && workspace !== "audio" && (isPcDimension ? <div className={`relative z-20 grid h-20 shrink-0 grid-cols-12 items-center gap-4 border-t border-zinc-800/80 px-6 backdrop-blur-xl transition-colors duration-200 ${visibleWallpaperPalette ? "" : isWallpaperVisible ? "bg-black/80" : "bg-[#121216]/95"}`} style={visibleWallpaperPalette ? {
							backgroundColor: visibleWallpaperPalette.miniBg,
							borderColor: visibleWallpaperPalette.subtleBorder,
							color: visibleWallpaperPalette.text
						} : undefined}>
      <button type="button" onClick={() => setWorkspace("audio")} className="col-span-4 flex min-w-0 items-center gap-3 text-left hover:opacity-90">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-900">
          {currentAudioMeta.coverUrl ? <img src={currentAudioMeta.coverUrl} alt={currentAudioMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-5 w-5 text-zinc-500" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" style={{ color: visibleWallpaperPalette ? visibleWallpaperPalette.text : "#ffffff" }}>
            {currentAudioMeta.title}
          </p>
          <p className="truncate text-xs" style={{ color: visibleWallpaperPalette ? visibleWallpaperPalette.mutedText : "#a1a1aa" }}>
            {currentAudioMeta.artist}
          </p>
        </div>
      </button>
      <div className="col-span-5 flex flex-col items-center justify-center gap-1">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShuffle((s) => !s)} aria-label="Toggle shuffle" className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${shuffle ? "text-violet-400" : "text-zinc-400"}`} style={shuffle && visibleWallpaperPalette ? { color: visibleWallpaperPalette.accentLight } : undefined}>
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={handlePrevTrack} aria-label="Previous track" className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10">
            <SkipBack className="h-4 w-4 fill-current" />
          </button>
          <button type="button" onClick={handleTogglePlayPause} aria-label={isPlaying ? "Pause" : "Play"} className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-95 ${visibleWallpaperPalette ? "" : "bg-violet-600 text-white"}`} style={visibleWallpaperPalette ? {
												backgroundColor: visibleWallpaperPalette.accent,
												color: visibleWallpaperPalette.accentContrastText
											} : undefined}>
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <button type="button" onClick={() => handleNextTrack()} aria-label="Next track" className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10">
            <SkipForward className="h-4 w-4 fill-current" />
          </button>
          <button type="button" onClick={() => setRepeatMode((m) => m === "off" ? "all" : m === "all" ? "one" : "off")} aria-label={`Repeat: ${repeatMode}`} className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${repeatMode !== "off" ? "text-violet-400" : "text-zinc-400"}`} style={repeatMode !== "off" && visibleWallpaperPalette ? { color: visibleWallpaperPalette.accentLight } : undefined}>
            <Repeat className="h-3.5 w-3.5" />
            {repeatMode === "one" && <span className="absolute right-1 top-1 font-mono text-[8px] font-bold">1</span>}
          </button>
        </div>
        <div className="flex w-full max-w-md items-center gap-2">
          <span className="w-10 text-right font-mono text-[10px] text-zinc-400 tabular-nums">
            {formatDuration(currentTime)}
          </span>
          <div className="flex-1">
            <SteadyScrubber value={currentTime} max={duration > 0 ? duration : currentAudioMeta.duration || 1} onChange={handleSeek} accentColor={visibleWallpaperPalette ? visibleWallpaperPalette.accentLight : "#8b5cf6"} ariaLabel="Seek audio position" />
          </div>
          <span className="w-10 font-mono text-[10px] text-zinc-400 tabular-nums">
            {formatDuration(duration > 0 ? duration : currentAudioMeta.duration || 0)}
          </span>
        </div>
      </div>
      <div className="col-span-3 flex items-center justify-end gap-2">
        <Volume2 className="h-4 w-4 shrink-0 text-zinc-400" />
        <input type="range" min={0} max={1} step={.01} value={volume} onChange={(e) => handleVolumeChange(Number(e.target.value))} aria-label="Playback volume" className="w-24 accent-violet-400" />
        <button type="button" onClick={() => setWorkspace("audio")} aria-label="Open audio player" title="Open Audio Player" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 hover:text-white">
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div> : <div className={`relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-t border-zinc-800/80 px-4 transition-colors duration-200 ${visibleWallpaperPalette ? "" : isWallpaperVisible ? "bg-black/75" : "bg-[#121216]"}`} style={visibleWallpaperPalette ? {
							backgroundColor: visibleWallpaperPalette.miniBg,
							borderColor: visibleWallpaperPalette.subtleBorder,
							color: visibleWallpaperPalette.text
						} : undefined}>
      <button type="button" onClick={() => setWorkspace("audio")} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900 flex items-center justify-center">
          {currentAudioMeta.coverUrl ? <img src={currentAudioMeta.coverUrl} alt={currentAudioMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold" style={{ color: visibleWallpaperPalette ? visibleWallpaperPalette.text : "#ffffff" }}>
            {currentAudioMeta.title}
          </p>
          <p className="truncate text-[11px]" style={{ color: visibleWallpaperPalette ? visibleWallpaperPalette.mutedText : "#a1a1aa" }}>
            {currentAudioMeta.artist}
          </p>
        </div>
      </button>
      <div className="flex items-center gap-1">
        <button type="button" onClick={handleTogglePlayPause} aria-label={isPlaying ? "Pause" : "Play"} className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${visibleWallpaperPalette ? "" : "bg-violet-600 text-white"}`} style={visibleWallpaperPalette ? {
									backgroundColor: visibleWallpaperPalette.accent,
									color: visibleWallpaperPalette.accentContrastText
								} : undefined}>
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>
        <button type="button" onClick={() => handleNextTrack()} aria-label="Next track" className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-300 hover:bg-zinc-800" style={visibleWallpaperPalette ? { color: visibleWallpaperPalette.text } : undefined}>
          <SkipForward className="h-4 w-4" />
        </button>
      </div>
    </div>)}
    {!isPcDimension && <nav aria-label="Primary workspaces" className={`relative z-30 grid h-14 shrink-0 grid-cols-4 border-t border-zinc-800/80 transition-colors duration-200 ${visibleWallpaperPalette ? "" : isWallpaperVisible ? "bg-black/75" : "bg-[#09090b]"}`} style={visibleWallpaperPalette ? {
							backgroundColor: visibleWallpaperPalette.navBg,
							borderColor: visibleWallpaperPalette.subtleBorder
						} : undefined}>
      {navItems.map((item) => {
							const active = workspace === item.id;
							return <button key={item.id} type="button" onClick={() => setWorkspace(item.id)} className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${active ? visibleWallpaperPalette ? "" : "text-[#5ea3ff]" : "text-zinc-400 hover:text-zinc-200"}`} style={active && visibleWallpaperPalette ? { color: visibleWallpaperPalette.accentLight } : undefined}>
        {item.icon}
        <span className="text-[10px] font-medium tracking-tight">
          {item.label}
        </span>
      </button>;
						})}
    </nav>}
  </main>
  <PermissionsSheet open={permissionsOpen} onClose={() => setPermissionsOpen(false)} permissions={permissions} hasLiveFolder={Boolean(rootHandle) || nativeStorageConnected} linkedFolderName={(rootHandle === null || rootHandle === undefined ? undefined : rootHandle.name) || (nativeStorageConnected ? "Internal Storage" : null)} totalFilesCount={entries.length} reconciledDeletionsCount={reconciledDeletionsCount} nativeObserverActive={nativeObserverActive} onTogglePermission={handleTogglePermission} onToggleDisplayOverOtherApps={handleToggleDisplayOverOtherApps} onConnectLiveFolder={handleConnectLiveFolder} onPickFallbackDirectory={handlePickFallbackDirectory} onPickMultipleFiles={handlePickMultipleFiles} onManualSync={() => syncLiveDirectory()} onRescanOriginalMetadata={handleRescanOriginalArtAndDates} syncing={syncing} gestureLockSettings={gestureLockSettings} isSecurityUnlocked={isSecurityUnlocked} onOpenGestureSecurity={handleOpenGestureSecurity} onExportStandaloneHtml={() => void handleExportStandaloneHtml()} onOpenBackupRestore={(tab) => { setPermissionsOpen(false); handleOpenBackupRestore(tab); }} onClearAllUploadedData={handleClearAllUploadedData} />
  <BackupRestoreModal open={backupModalState.open} initialTab={backupModalState.tab} onClose={() => setBackupModalState((prev) => ({ ...prev, open: false }))} liveStats={backupLiveStats} folderPrefs={folderPrefs} onExportBackup={handleExportLibraryBackup} onInspectBackup={handleInspectBackupFile} onConfirmRestore={handleConfirmRestoreBackup} />
  <GestureSecurityModal open={gestureSecurityOpen} settings={gestureLockSettings} folders={folders} isUnlocked={isSecurityUnlocked} onClose={() => setGestureSecurityOpen(false)} onToggleEnableLock={handleToggleEnableGestureLock} onRequestChangePattern={handleRequestChangePattern} onUpdateSettings={updateGestureSettings} onToggleFolderLock={handleToggleFolderLock} onLockNow={lockSecurityNow} onUnlockSession={() => {
					setGestureSecurityOpen(false);
					requestSecurityUnlock("Unlock Session", "Draw your finger gesture to unlock protected areas", () => setGestureSecurityOpen(true));
				}} onExportStandaloneHtml={() => void handleExportStandaloneHtml()} />
  <GestureLockModal open={gesturePrompt.open} mode={gesturePrompt.mode} targetTitle={gesturePrompt.title} targetSubtitle={gesturePrompt.subtitle} settings={gestureLockSettings} onBack={() => setGesturePrompt({
					open: false,
					mode: "unlock"
				})} onUnlockSuccess={() => {
					const cb = gesturePrompt.onVerified;
					markSecurityUnlocked();
					setGesturePrompt({
						open: false,
						mode: "unlock"
					});
					cb === null || cb === undefined || cb();
				}} onPatternSaved={(pattern) => {
					gesturePrompt.onPatternDone?.(pattern);
				}} />
  <ArtworkEditorModal open={Boolean(artworkEntry)} entry={artworkEntry} trackMeta={artworkEntry ? trackMetaMap[artworkEntry.id] || null : null} deviceImages={imageEntries} onClose={() => setArtworkEntry(null)} onSaveMetadata={handleSaveTrackMetadata} />
  <PdfReaderModal open={Boolean(openPdfEntry)} entry={openPdfEntry} docState={openPdfEntry ? pdfStates[openPdfEntry.id] || null : null} activeTheme={activePdfTheme} universeImages={universeImages} generatingThemeId={generatingThemeId} aiError={aiError} soundEnabled={pdfSoundEnabled} voiceReaders={allVoiceReaders} activeVoiceReaderId={activeVoiceReaderId} ttsServerUrl={ttsServerUrl} onSelectVoiceReader={(id) => {
					setActiveVoiceReaderId(id);
					saveActiveVoiceReaderId(id);
				}} onToggleSound={() => {
					setPdfSoundEnabled((prev) => {
						const next = !prev;
						try {
							localStorage.setItem("kurodeck_pdf_sound", next ? "1" : "0");
						} catch {}
						return next;
					});
				}} onClose={() => {
					setOpenPdfEntry(null);
					if (isGestureLockActive && gestureLockSettings.autoLockMinutes === 0) setSecurityUnlockedUntil(null);
				}} onChangeTheme={(theme) => {
					setActivePdfTheme(theme);
					setAiError(null);
					saveActivePdfTheme(theme);
				}} onGenerateAiImage={handleGenerateUniverseAiImage} onClearAiImage={handleClearUniverseAiImage} onUpdateDocState={(id, patch) => {
					setPdfStates((prev) => {
						const merged = {
							...prev[id] || {
								id,
								starred: false,
								lastOpenedAt: Date.now(),
								currentPage: 1,
								totalPages: 0,
								zoom: 1
							},
							...patch
						};
						savePdfState(merged);
						return {
							...prev,
							[id]: merged
						};
					});
				}} />
  {assignImageEntry && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" onClick={() => setAssignImageEntry(null)}>
    <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 sm:rounded-2xl">
      <h3 className="font-display text-base font-semibold text-white">
        Choose Song for "
        {assignImageEntry.name}
        "
      </h3>
      {audioEntries.length === 0 ? <p className="mt-2 text-xs text-zinc-400">No audio tracks loaded yet.</p> : <div className="steady-scroll mt-3 max-h-72 divide-y divide-zinc-800/80 overflow-y-auto">
        {audioEntries.map((track) => {
								const meta = trackMetaMap[track.id];
								return <button key={track.id} type="button" onClick={async () => {
										const imgFile = await resolveEntryFile(assignImageEntry);
										if (!imgFile) return;
										await handleSaveTrackMetadata(track.id, {
											title: (meta === null || meta === undefined ? undefined : meta.title) || track.name.replace(/\.[^.]+$/, ""),
											artist: (meta === null || meta === undefined ? undefined : meta.artist) || "<unknown>",
											album: (meta === null || meta === undefined ? undefined : meta.album) || "",
											genre: meta === null || meta === undefined ? undefined : meta.genre,
											year: meta === null || meta === undefined ? undefined : meta.year,
											coverBlob: imgFile
										});
										setAssignImageEntry(null);
									}} className="flex min-h-[48px] w-full items-center justify-between gap-2 px-2 py-2 text-left hover:bg-zinc-800 rounded-lg">
          <span className="truncate text-sm text-zinc-100">
            {(meta === null || meta === undefined ? undefined : meta.title) || track.name}
          </span>
          <span className="shrink-0 text-xs text-zinc-400">
            {(meta === null || meta === undefined ? undefined : meta.artist) || ""}
          </span>
        </button>;
							})}
      </div>}
      <button type="button" onClick={() => setAssignImageEntry(null)} className="mt-3 min-h-[44px] w-full rounded-xl border border-zinc-800 text-sm text-zinc-300 hover:bg-zinc-900">Cancel</button>
    </div>
  </div>}
  {toast && <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-zinc-700/80 bg-zinc-900/95 px-4 py-2 text-xs font-medium text-zinc-100 shadow-lg backdrop-blur-md lg:bottom-6">
    {toast}
  </div>}
</div>;
}
