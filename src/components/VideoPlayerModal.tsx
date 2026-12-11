import { formatBytes, formatDuration, resolveEntryFile } from "../lib/fileSystem";
import { loadAudioEngineSettings } from "../lib/audioDsp";
import {
	captureVideoThumbnailDataUrl,
	clearAndroidMediaNotification,
	configureNativeMediaController,
	setActiveMediaSessionOwner,
	subscribeNativeMediaActions,
	subscribeNativeScreenState,
	syncAndroidMediaNotification,
	updateAndroidMediaPosition,
} from "../lib/mediaNotification";
import { openNativeVideoExternal, requestVideoHardwareAcceleration } from "../lib/nativeStorage";
import {
	loadVideoBookmarks,
	loadVideoProgressMapSync,
	loadVideoSubtitles,
	saveVideoBookmarks,
	saveVideoProgressSync,
	saveVideoSubtitles,
} from "../lib/storage";
import {
	detectSubtitleFormat,
	findActiveSubtitleCues,
	formatSubtitleFileLabel,
	parseSubtitleText,
} from "../lib/subtitles";
import {
	UNIVERSAL_CODEC_FAMILIES,
	abortActiveUniversalVideoJob,
	prepareUniversalVideoPlayback,
	shouldPreferUniversalDecodeFirst,
	shouldPreferUniversalDecodeFirstAsync,
} from "../lib/universalVideoEngine";
import { SteadyScrubber } from "./SteadyScrubber";
import {
	ArrowLeft,
	Bookmark,
	BookmarkPlus,
	Camera,
	Captions,
	Cast,
	Check,
	ChevronRight,
	EllipsisVertical,
	ExternalLink,
	FlipHorizontal2,
	Headphones,
	ListVideo,
	LoaderCircle,
	Lock,
	LockOpen,
	Maximize,
	Maximize2,
	Minimize2,
	Music,
	Pause,
	PictureInPicture2,
	Play,
	Repeat,
	RotateCcw,
	RotateCw,
	SkipBack,
	SkipForward,
	SlidersHorizontal,
	Smartphone,
	Sparkles,
	Sun,
	Timer,
	Trash2,
	Upload,
	Volume2,
	VolumeX,
	X,
	ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { NativeHardwareAccelerationStatus } from "../lib/nativeStorage";
import type { UniversalVideoProgress } from "../lib/universalVideoEngine";
import type { FileEntry, SubtitleTrack, VideoBookmark } from "../types";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";

type DecoderMode = "HW" | "HW+" | "SW";
type AspectMode = "fit" | "fill" | "16:9" | "4:3" | "stretch";
type RotationMode = "auto" | "landscape" | "portrait";
type EqPresetId = "normal" | "cinema" | "voice" | "bass" | "night" | "custom";
type PicturePresetId = "standard" | "cinema-hdr" | "vivid" | "warm-night" | "noir";
type ActiveSheet =
	| "audio"
	| "picture"
	| "subtitles"
	| "speed"
	| "bookmarks"
	| "playlist"
	| "sleep"
	| "menu"
	| "info"
	| null;
type SubtitleSize = "sm" | "md" | "lg";
type GestureHudState = {
	type: "brightness" | "volume" | "seek" | "jump" | "speed" | "zoom";
	label: string;
	pct?: number;
} | null;
type ActiveCodecInfo = {
	label: string;
	raw: string;
	pipeline: "SW-Remux" | "SW-FFmpeg";
} | null;
type MediaControllerStatus = Awaited<ReturnType<typeof configureNativeMediaController>> | null;

interface PictureGrade {
	preset: PicturePresetId;
	brightness: number; // 0.15 - 1.5
	contrast: number; // 0.6 - 1.5
	saturation: number; // 0 - 1.7
	warmth: number; // 0 - 0.55 (sepia night comfort)
}

const DEFAULT_PICTURE_GRADE: PictureGrade = {
	preset: "standard",
	brightness: 1,
	contrast: 1,
	saturation: 1,
	warmth: 0,
};

const PICTURE_PRESETS: Record<PicturePresetId, { label: string; grade: PictureGrade }> = {
	standard: {
		label: "Standard",
		grade: { preset: "standard", brightness: 1, contrast: 1, saturation: 1, warmth: 0 },
	},
	"cinema-hdr": {
		label: "Cinema HDR",
		grade: { preset: "cinema-hdr", brightness: 1.04, contrast: 1.16, saturation: 1.12, warmth: 0.04 },
	},
	vivid: {
		label: "Vivid",
		grade: { preset: "vivid", brightness: 1.06, contrast: 1.12, saturation: 1.32, warmth: 0 },
	},
	"warm-night": {
		label: "Night Comfort",
		grade: { preset: "warm-night", brightness: 0.88, contrast: 0.96, saturation: 0.92, warmth: 0.34 },
	},
	noir: {
		label: "Noir B&W",
		grade: { preset: "noir", brightness: 1, contrast: 1.24, saturation: 0, warmth: 0 },
	},
};

const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const ASPECT_ORDER: AspectMode[] = ["fit", "fill", "16:9", "4:3", "stretch"];
const EQ_BAND_LABELS = ["60Hz", "230Hz", "910Hz", "3.6kHz", "14kHz"];

const EQ_PRESETS: Record<Exclude<EqPresetId, "custom">, { label: string; gains: number[] }> = {
	normal: { label: "Normal", gains: [0, 0, 0, 0, 0] },
	cinema: { label: "Cinema", gains: [3.5, 1.5, -1, 2.5, 4] },
	voice: { label: "Voice Boost", gains: [-2, 1, 5, 4, 1] },
	bass: { label: "Bass Boost", gains: [6, 4, 0, 1, 1.5] },
	night: { label: "Night Mode", gains: [-3, 1, 3, 2, -2] },
};

function formatShortCountdown(totalSec: number): string {
	const s = Math.max(0, Math.floor(totalSec));
	const m = Math.floor(s / 60);
	const rem = s % 60;
	return `${m}:${String(rem).padStart(2, "0")}`;
}

const VIDEO_FAVORITES_STORAGE_KEY = "symphony_video_favorites_v1";

function loadVideoFavoriteMap(): Record<string, boolean> {
	try {
		const raw = localStorage.getItem(VIDEO_FAVORITES_STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
	} catch {
		return {};
	}
}

function saveVideoFavorite(videoId: string, favorite: boolean): void {
	try {
		const map = loadVideoFavoriteMap();
		if (favorite) map[videoId] = true;
		else delete map[videoId];
		localStorage.setItem(VIDEO_FAVORITES_STORAGE_KEY, JSON.stringify(map));
	} catch {
		// Ignore localStorage quota failure
	}
}

export const VideoPlayerModal = ({
	entry,
	videoPlaylist = [],
	deviceSubtitles = [],
	onSelectVideo,
	onClose,
	onProgressUpdated,
	accentColor = "#38bdf8",
}: {
	entry: FileEntry | null;
	videoPlaylist?: FileEntry[];
	deviceSubtitles?: FileEntry[];
	onSelectVideo?: (entry: FileEntry) => void;
	onClose: () => void;
	onProgressUpdated?: () => void;
	accentColor?: string;
}) => {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const videoRef = useRef<HTMLVideoElement | null>(null);
	const subtitleInputRef = useRef<HTMLInputElement | null>(null);
	const hudTimerRef = useRef<number | null>(null);
	const toastTimerRef = useRef<number | null>(null);
	const gestureMeterTimerRef = useRef<number | null>(null);
	const holdSpeedTimerRef = useRef<number | null>(null);
	const resumeBannerTimerRef = useRef<number | null>(null);
	const lastSavedProgressSecRef = useRef<number>(-10);
	const restoredResumeForIdRef = useRef<string | null>(null);

	const audioCtxRef = useRef<AudioContext | null>(null);
	const gainNodeRef = useRef<GainNode | null>(null);
	const eqFiltersRef = useRef<BiquadFilterNode[]>([]);
	const mediaSourceAttachedRef = useRef(false);

	const [videoUrl, setVideoUrl] = useState<string | null>(null);
	const [isPlaying, setIsPlaying] = useState(true);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const [volume, setVolume] = useState(1);
	const [audioBoost, setAudioBoost] = useState(1);
	const [muted, setMuted] = useState(false);

	const [pictureGrade, setPictureGrade] = useState<PictureGrade>(DEFAULT_PICTURE_GRADE);
	const [videoZoom, setVideoZoom] = useState(1);
	const [mirrorFlip, setMirrorFlip] = useState(false);

	const [speed, setSpeed] = useState(1);
	const [holdBoost2x, setHoldBoost2x] = useState(false);
	const [decoderMode, setDecoderMode] = useState<DecoderMode>("HW");
	const [aspectMode, setAspectMode] = useState<AspectMode>("fit");
	const [rotationMode, setRotationMode] = useState<RotationMode>("auto");
	const [loopVideo, setLoopVideo] = useState(false);
	const [autoPlayNext, setAutoPlayNext] = useState(true);

	const [abLoop, setAbLoop] = useState<{ a: number | null; b: number | null; active: boolean }>({
		a: null,
		b: null,
		active: false,
	});

	const [eqPreset, setEqPreset] = useState<EqPresetId>("normal");
	const [customEqGains, setCustomEqGains] = useState<number[]>([0, 0, 0, 0, 0]);

	const [hudVisible, setHudVisible] = useState(true);
	const [quickToolsExpanded, setQuickToolsExpanded] = useState(true);
	const [screenLocked, setScreenLocked] = useState(false);
	const [lockHintVisible, setLockHintVisible] = useState(false);
	const [backgroundAudioMode, setBackgroundAudioMode] = useState(false);
	const [isFullscreen, setIsFullscreen] = useState(false);
	const [shutterFlash, setShutterFlash] = useState(false);
	const [toastMsg, setToastMsg] = useState<string | null>(null);
	const [resumePromptSec, setResumePromptSec] = useState<number | null>(null);
	const [isBuffering, setIsBuffering] = useState(false);
	const [playbackError, setPlaybackError] = useState<string | null>(null);
	const [videoDims, setVideoDims] = useState({ w: 0, h: 0 });
	const [hwAccelStatus, setHwAccelStatus] = useState<NativeHardwareAccelerationStatus | null>(null);
	const [mediaControllerStatus, setMediaControllerStatus] = useState<MediaControllerStatus>(null);
	const [transcodeProgress, setTranscodeProgress] = useState<
		UniversalVideoProgress | { stage: "loading"; codecLabel: string; progress: number } | null
	>(null);
	const [activeCodecInfo, setActiveCodecInfo] = useState<ActiveCodecInfo>(null);

	const [sleepMode, setSleepMode] = useState<"off" | "countdown" | "end-of-video">("off");
	const [sleepRemainingSec, setSleepRemainingSec] = useState(0);

	const [bookmarks, setBookmarks] = useState<VideoBookmark[]>([]);
	const [bookmarkDraftLabel, setBookmarkDraftLabel] = useState("");
	const [videoArtworkDataUrl, setVideoArtworkDataUrl] = useState<string | null>(null);
	const [isVideoFavorite, setIsVideoFavorite] = useState(false);

	const lastTimeUpdateRef = useRef(0);
	const lastMediaPosSyncRef = useRef(0);
	const currentTimeRef = useRef(0);
	currentTimeRef.current = currentTime;
	const durationRef = useRef(0);
	durationRef.current = duration;
	const decoderModeRef = useRef<DecoderMode>("HW");
	const wantAutoPlayRef = useRef(true);
	const isPlayingRef = useRef(true);
	const pausedByFocusRef = useRef(false);
	const restoredSubInitForIdRef = useRef<string | null>(null);
	const entryRef = useRef<FileEntry | null>(entry);
	entryRef.current = entry;
	const onProgressUpdatedRef = useRef(onProgressUpdated);
	onProgressUpdatedRef.current = onProgressUpdated;
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;
	const universalAbortRef = useRef<AbortController | null>(null);
	const universalFallbackAttemptRef = useRef<"none" | "remux-or-auto" | "force-transcode">("none");
	const nativeBlobUrlRef = useRef<string | null>(null);
	const universalBlobUrlRef = useRef<string | null>(null);

	const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
	const [uploadedSubtitles, setUploadedSubtitles] = useState<SubtitleTrack[]>([]);
	const [deviceMatchedSubtitles, setDeviceMatchedSubtitles] = useState<SubtitleTrack[]>([]);
	const [activeSubtitleId, setActiveSubtitleId] = useState<string | null>(null);
	const [subtitleDelaySec, setSubtitleDelaySec] = useState(0);
	const [subtitleSize, setSubtitleSize] = useState<SubtitleSize>("md");
	const [subtitleElevated, setSubtitleElevated] = useState(false);
	const [gestureHud, setGestureHud] = useState<GestureHudState>(null);
	const [doubleTapFeedback, setDoubleTapFeedback] = useState<"left" | "right" | null>(null);

	const tapTrackerRef = useRef<{ time: number; side: "left" | "right" | "center" }>({
		time: 0,
		side: "center",
	});
	const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
	const pinchStartRef = useRef<{ dist: number; startZoom: number } | null>(null);

	const gestureDragRef = useRef<{
		active: boolean;
		startX: number;
		startY: number;
		startTime: number;
		startBrightness: number;
		startVolume: number;
		mode: "none" | "brightness" | "volume" | "seek" | "hold-2x";
		previewTime: number;
	}>({
		active: false,
		startX: 0,
		startY: 0,
		startTime: 0,
		startBrightness: 1,
		startVolume: 1,
		mode: "none",
		previewTime: 0,
	});

	const [viewport, setViewport] = useState(() => ({
		w: typeof window !== "undefined" ? window.innerWidth : 1280,
		h: typeof window !== "undefined" ? window.innerHeight : 720,
	}));

	useEffect(() => {
		const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
		const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
		window.addEventListener("resize", onResize);
		document.addEventListener("fullscreenchange", onFsChange);
		return () => {
			window.removeEventListener("resize", onResize);
			document.removeEventListener("fullscreenchange", onFsChange);
		};
	}, []);

	const showPlayerToast = useCallback((msg: string) => {
		setToastMsg(msg);
		if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
		toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2200);
	}, []);

	const flashGestureHud = useCallback((payload: GestureHudState, autoClearMs = 950) => {
		setGestureHud(payload);
		if (gestureMeterTimerRef.current) window.clearTimeout(gestureMeterTimerRef.current);
		if (autoClearMs > 0) {
			gestureMeterTimerRef.current = window.setTimeout(() => setGestureHud(null), autoClearMs);
		}
	}, []);

	const scheduleHudAutoHide = useCallback(() => {
		if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
		if (activeSheet || !isPlaying || screenLocked) return;
		hudTimerRef.current = window.setTimeout(() => {
			setHudVisible(false);
		}, 3800);
	}, [activeSheet, isPlaying, screenLocked]);

	const revealHud = useCallback(() => {
		if (screenLocked) {
			setLockHintVisible(true);
			if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
			hudTimerRef.current = window.setTimeout(() => setLockHintVisible(false), 2400);
			return;
		}
		setHudVisible(true);
		scheduleHudAutoHide();
	}, [screenLocked, scheduleHudAutoHide]);

	useEffect(() => {
		scheduleHudAutoHide();
		return () => {
			if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
		};
	}, [scheduleHudAutoHide]);

	useEffect(() => {
		decoderModeRef.current = decoderMode;
	}, [decoderMode]);

	useEffect(() => {
		isPlayingRef.current = isPlaying;
	}, [isPlaying]);

	// Persist current video progress silently without triggering parent re-renders mid-playback
	const flushProgressSave = useCallback((videoId: string, timeSec: number, durSec: number, notifyParent = false) => {
		if (!videoId || !Number.isFinite(durSec) || durSec <= 0) return;
		saveVideoProgressSync(videoId, timeSec, durSec);
		if (notifyParent) onProgressUpdatedRef.current?.();
	}, []);

	// Sleep timer countdown
	useEffect(() => {
		if (sleepMode !== "countdown") return;
		const id = window.setInterval(() => {
			setSleepRemainingSec((prev) => {
				if (prev <= 1) {
					setSleepMode("off");
					if (videoRef.current && !videoRef.current.paused) {
						videoRef.current.pause();
					}
					setIsPlaying(false);
					setHudVisible(true);
					showPlayerToast("Sleep timer paused video");
					return 0;
				}
				return prev - 1;
			});
		}, 1000);
		return () => window.clearInterval(id);
	}, [sleepMode, showPlayerToast]);

	const startNativeDirectStream = useCallback(
		async (targetEntry: FileEntry, isCancelled: () => boolean) => {
			if (nativeBlobUrlRef.current) {
				URL.revokeObjectURL(nativeBlobUrlRef.current);
				nativeBlobUrlRef.current = null;
			}
			if (targetEntry.nativeUrl) {
				setVideoUrl(targetEntry.nativeUrl);
				return;
			}
			if (targetEntry.file) {
				const objUrl = URL.createObjectURL(targetEntry.file);
				nativeBlobUrlRef.current = objUrl;
				setVideoUrl(objUrl);
				return;
			}
			const file = await resolveEntryFile(targetEntry);
			if (isCancelled()) return;
			if (!file) {
				setPlaybackError("Unable to read video file from storage");
				return;
			}
			const objUrl = URL.createObjectURL(file);
			nativeBlobUrlRef.current = objUrl;
			setVideoUrl(objUrl);
		},
		[]
	);

	const runUniversalDecode = useCallback(
		async (targetEntry: FileEntry, opts?: { forceTranscode?: boolean; reasonToast?: string }) => {
			if (universalAbortRef.current) universalAbortRef.current.abort();
			const ac = new AbortController();
			universalAbortRef.current = ac;
			setPlaybackError(null);
			setIsBuffering(false);
			setTranscodeProgress({
				stage: "loading",
				codecLabel: "Universal Decoder",
				progress: 2,
			});
			try {
				const res = await prepareUniversalVideoPlayback(targetEntry, {
					forceTranscode: opts?.forceTranscode,
					signal: ac.signal,
					onProgress: (u) => {
						if (!ac.signal.aborted) setTranscodeProgress(u);
					},
				});
				if (ac.signal.aborted) return;
				const nextUrl = URL.createObjectURL(res.blob);
				if (universalBlobUrlRef.current) URL.revokeObjectURL(universalBlobUrlRef.current);
				universalBlobUrlRef.current = nextUrl;
				if (res.width > 0 && res.height > 0) setVideoDims({ w: res.width, h: res.height });
				if (res.durationSec > 0) setDuration(res.durationSec);
				setActiveCodecInfo({
					label: res.codecLabel,
					raw: res.codecRaw,
					pipeline: res.mode === "remux" ? "SW-Remux" : "SW-FFmpeg",
				});
				setTranscodeProgress(null);
				setVideoUrl(nextUrl);
				setIsPlaying(true);
				if (opts?.reasonToast) showPlayerToast(opts.reasonToast);
				else showPlayerToast(`${res.codecLabel} · ${res.mode === "remux" ? "Fast Remux" : "Software Decoded"}`);
			} catch (err) {
				if ((err instanceof Error && err.name === "AbortError") || ac.signal.aborted) return;
				setTranscodeProgress(null);
				setIsBuffering(false);
				setIsPlaying(false);
				setHudVisible(true);
				setPlaybackError(err instanceof Error ? err.message : "This video format or audio codec could not be decoded.");
			}
		},
		[showPlayerToast]
	);

	const runUniversalDecodeRef = useRef(runUniversalDecode);
	runUniversalDecodeRef.current = runUniversalDecode;
	const startNativeDirectStreamRef = useRef(startNativeDirectStream);
	startNativeDirectStreamRef.current = startNativeDirectStream;

	const entryId = entry?.id ?? null;

	useEffect(() => {
		let cancelled = false;
		const activeEntry = entryRef.current;
		if (universalAbortRef.current) {
			universalAbortRef.current.abort();
			universalAbortRef.current = null;
		}
		if (nativeBlobUrlRef.current) {
			URL.revokeObjectURL(nativeBlobUrlRef.current);
			nativeBlobUrlRef.current = null;
		}
		if (universalBlobUrlRef.current) {
			URL.revokeObjectURL(universalBlobUrlRef.current);
			universalBlobUrlRef.current = null;
		}
		if (mediaSourceAttachedRef.current) {
			mediaSourceAttachedRef.current = false;
			eqFiltersRef.current = [];
			gainNodeRef.current = null;
			if (audioCtxRef.current) {
				audioCtxRef.current.close().catch(() => {});
				audioCtxRef.current = null;
			}
		}
		if (!activeEntry || !entryId) {
			abortActiveUniversalVideoJob();
			setVideoUrl(null);
			setTranscodeProgress(null);
			setActiveCodecInfo(null);
			setResumePromptSec(null);
			restoredResumeForIdRef.current = null;
			return;
		}

		lastSavedProgressSecRef.current = -10;
		lastMediaPosSyncRef.current = 0;
		pausedByFocusRef.current = false;
		restoredResumeForIdRef.current = null;
		wantAutoPlayRef.current = true;
		setResumePromptSec(null);
		setCurrentTime(0);
		setDuration(activeEntry.durationSec || 0);
		setIsVideoFavorite(Boolean(loadVideoFavoriteMap()[activeEntry.id]));
		setVideoArtworkDataUrl(null);
		setIsPlaying(true);
		setActiveSheet(null);
		setSubtitleDelaySec(0);
		setAbLoop({ a: null, b: null, active: false });
		setVideoZoom(1);
		setMirrorFlip(false);
		setIsBuffering(false);
		setPlaybackError(null);
		setTranscodeProgress(null);
		setActiveCodecInfo(null);
		setVideoUrl(null);
		setVideoDims({ w: activeEntry.videoWidth || 0, h: activeEntry.videoHeight || 0 });

		if (decoderModeRef.current === "SW" || shouldPreferUniversalDecodeFirst(activeEntry)) {
			universalFallbackAttemptRef.current = decoderModeRef.current === "SW" ? "force-transcode" : "remux-or-auto";
			runUniversalDecodeRef.current(activeEntry, { forceTranscode: decoderModeRef.current === "SW" });
		} else if (activeEntry.name.toLowerCase().endsWith(".mkv")) {
			void shouldPreferUniversalDecodeFirstAsync(activeEntry).then((preferUniversal) => {
				if (cancelled) return;
				if (preferUniversal) {
					universalFallbackAttemptRef.current = "remux-or-auto";
					runUniversalDecodeRef.current(activeEntry, { forceTranscode: false });
				} else {
					universalFallbackAttemptRef.current = "none";
					startNativeDirectStreamRef.current(activeEntry, () => cancelled);
				}
			});
		} else {
			universalFallbackAttemptRef.current = "none";
			startNativeDirectStreamRef.current(activeEntry, () => cancelled);
		}

		return () => {
			cancelled = true;
			const v = videoRef.current;
			if (v && Number.isFinite(v.duration) && v.duration > 0) {
				flushProgressSave(activeEntry.id, v.currentTime, v.duration, true);
			}
			if (universalAbortRef.current) {
				universalAbortRef.current.abort();
				universalAbortRef.current = null;
			}
			abortActiveUniversalVideoJob();
			if (nativeBlobUrlRef.current) {
				URL.revokeObjectURL(nativeBlobUrlRef.current);
				nativeBlobUrlRef.current = null;
			}
			if (universalBlobUrlRef.current) {
				URL.revokeObjectURL(universalBlobUrlRef.current);
				universalBlobUrlRef.current = null;
			}
		};
	}, [entryId, flushProgressSave]);

	// Load bookmarks for active video
	useEffect(() => {
		let cancelled = false;
		if (!entryId) {
			setBookmarks([]);
			return;
		}
		loadVideoBookmarks(entryId).then((list) => {
			if (!cancelled) {
				setBookmarks([...list].sort((a, b) => a.timeSec - b.timeSec));
			}
		});
		return () => {
			cancelled = true;
		};
	}, [entryId]);

	useEffect(() => {
		if (!entry) return;
		let active = true;
		const preferHw = decoderMode !== "SW";
		const effW = videoDims.w || entry.videoWidth || 0;
		const effH = videoDims.h || entry.videoHeight || 0;
		const is4kVideo = Boolean(entry.is4k || Math.max(effW, effH) >= 3800 || Math.min(effW, effH) >= 2100);
		(async () => {
			const [hwRes, ctrlRes] = await Promise.all([
				requestVideoHardwareAcceleration({ keepScreenOn: false, preferHighRes: preferHw }),
				configureNativeMediaController({
					preferHardwareDecoder: preferHw,
					decoderMode,
					isVideo: !backgroundAudioMode,
					is4k: is4kVideo,
					videoWidth: effW,
					videoHeight: effH,
					title: entry.name.replace(/\.[^.]+$/, ""),
				}),
			]);
			if (!active) return;
			setHwAccelStatus(hwRes);
			setMediaControllerStatus(ctrlRes);
		})();
		return () => {
			active = false;
		};
	}, [entry, decoderMode, isPlaying, backgroundAudioMode, videoDims.w, videoDims.h]);

	useEffect(() => {
		if (!entry) return;
		return () => {
			requestVideoHardwareAcceleration({ keepScreenOn: false, preferHighRes: true });
		};
	}, [entry]);

	const deviceSubtitlesKey = useMemo(
		() => deviceSubtitles.map((s) => s.id).join("|"),
		[deviceSubtitles]
	);
	const deviceSubtitlesRef = useRef(deviceSubtitles);
	deviceSubtitlesRef.current = deviceSubtitles;

	useEffect(() => {
		let cancelled = false;
		const activeEntry = entryRef.current;
		if (!activeEntry || !entryId) {
			restoredSubInitForIdRef.current = null;
			setUploadedSubtitles([]);
			setDeviceMatchedSubtitles([]);
			setActiveSubtitleId(null);
			return;
		}
		const baseName = activeEntry.name.replace(/\.[^.]+$/, "").toLowerCase();
		(async () => {
			const saved = await loadVideoSubtitles(activeEntry.id);
			if (cancelled) return;
			setUploadedSubtitles(saved);
			const sameFolderSubs = deviceSubtitlesRef.current.filter((sub) => {
				const subBase = sub.name.replace(/\.[^.]+$/, "").toLowerCase();
				return sub.folderPath === activeEntry.folderPath || subBase === baseName || subBase.startsWith(baseName);
			});
			const resolvedMatched: SubtitleTrack[] = [];
			for (const subEntry of sameFolderSubs) {
				const f = await resolveEntryFile(subEntry);
				if (!f || cancelled) continue;
				try {
					const text = await f.text();
					resolvedMatched.push({
						id: `dev:${subEntry.id}`,
						videoId: activeEntry.id,
						label: formatSubtitleFileLabel(subEntry.name),
						fileName: subEntry.name,
						rawText: text,
						format: detectSubtitleFormat(text, subEntry.name),
						createdAt: subEntry.lastModified || Date.now(),
					});
				} catch {
					// Ignore unreadable subtitle file
				}
			}
			if (cancelled) return;
			setDeviceMatchedSubtitles(resolvedMatched);
			if (restoredSubInitForIdRef.current !== activeEntry.id) {
				restoredSubInitForIdRef.current = activeEntry.id;
				if (saved.length > 0) setActiveSubtitleId(saved[0].id);
				else {
					const exactMatch = resolvedMatched.find(
						(s) => s.fileName.replace(/\.[^.]+$/, "").toLowerCase() === baseName
					);
					setActiveSubtitleId(exactMatch ? exactMatch.id : null);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [entryId, deviceSubtitlesKey]);

	const allSubtitles = useMemo(
		() => [...uploadedSubtitles, ...deviceMatchedSubtitles],
		[uploadedSubtitles, deviceMatchedSubtitles]
	);
	const activeSubtitleTrack = useMemo(
		() => allSubtitles.find((s) => s.id === activeSubtitleId) || null,
		[allSubtitles, activeSubtitleId]
	);
	const parsedSubtitleCues = useMemo(() => {
		if (!activeSubtitleTrack) return [];
		return parseSubtitleText(activeSubtitleTrack.rawText, activeSubtitleTrack.fileName);
	}, [activeSubtitleTrack]);
	const activeCues = useMemo(
		() => findActiveSubtitleCues(parsedSubtitleCues, currentTime, subtitleDelaySec),
		[parsedSubtitleCues, currentTime, subtitleDelaySec]
	);

	const effectivePlaybackRate = holdBoost2x ? 2 : speed;

	useEffect(() => {
		const v = videoRef.current;
		if (!v) return;
		v.playbackRate = effectivePlaybackRate;
		v.loop = loopVideo;
		v.muted = muted;
		v.volume = Math.min(1, Math.max(0, volume));
	}, [effectivePlaybackRate, loopVideo, muted, volume, videoUrl]);

	const ensureAudioGraph = useCallback(() => {
		const video = videoRef.current;
		if (!video) return;
		if (!mediaSourceAttachedRef.current) {
			try {
				const AudioCtx =
					window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
				if (!AudioCtx) return;
				const ctx = new AudioCtx();
				const source = ctx.createMediaElementSource(video);
				const freqs = [60, 230, 910, 3600, 14000];
				const filters = freqs.map((freq, idx) => {
					const f = ctx.createBiquadFilter();
					f.type = idx === 0 ? "lowshelf" : idx === freqs.length - 1 ? "highshelf" : "peaking";
					f.frequency.value = freq;
					f.Q.value = 1;
					f.gain.value = 0;
					return f;
				});
				const gainNode = ctx.createGain();
				gainNode.gain.value = 1;
				let prev: AudioNode = source;
				for (const f of filters) {
					prev.connect(f);
					prev = f;
				}
				prev.connect(gainNode);
				gainNode.connect(ctx.destination);
				audioCtxRef.current = ctx;
				eqFiltersRef.current = filters;
				gainNodeRef.current = gainNode;
				mediaSourceAttachedRef.current = true;
			} catch {
				// Ignore audio graph attachment errors on cross-origin/restricted streams
			}
		}
		if (audioCtxRef.current?.state === "suspended") audioCtxRef.current.resume().catch(() => {});
	}, []);

	const activeEqGains = useMemo(
		() => (eqPreset === "custom" ? customEqGains : EQ_PRESETS[eqPreset].gains),
		[eqPreset, customEqGains]
	);

	useEffect(() => {
		const needsGraph = eqPreset !== "normal" || audioBoost > 1 || activeEqGains.some((g) => Math.abs(g) > 0.1);
		if (needsGraph) ensureAudioGraph();
		eqFiltersRef.current.forEach((f, idx) => {
			f.gain.value = activeEqGains[idx] ?? 0;
		});
		if (gainNodeRef.current) {
			gainNodeRef.current.gain.value = decoderMode === "HW+" ? audioBoost : 1;
		}
	}, [eqPreset, activeEqGains, audioBoost, decoderMode, ensureAudioGraph]);

	useEffect(() => {
		return () => {
			if (holdSpeedTimerRef.current) window.clearTimeout(holdSpeedTimerRef.current);
			if (resumeBannerTimerRef.current) window.clearTimeout(resumeBannerTimerRef.current);
			if (audioCtxRef.current) {
				audioCtxRef.current.close().catch(() => {});
				audioCtxRef.current = null;
			}
			try {
				const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
				orientation?.unlock?.();
			} catch {
				// Ignore unlock error
			}
		};
	}, []);

	const togglePlayPause = useCallback(() => {
		const v = videoRef.current;
		if (!v) return;
		if (v.paused) {
			wantAutoPlayRef.current = true;
			const ctx = audioCtxRef.current;
			if (ctx?.state === "suspended") ctx.resume().catch(() => {});
			v.play()
				.then(() => setIsPlaying(true))
				.catch(() => {
					setIsPlaying(false);
					showPlayerToast("Unable to start playback");
				});
		} else {
			wantAutoPlayRef.current = false;
			v.pause();
			setIsPlaying(false);
		}
		revealHud();
	}, [revealHud, showPlayerToast]);

	const seekTo = useCallback(
		(targetSec: number, toastLabel?: string) => {
			const v = videoRef.current;
			if (!v) return;
			const maxD = duration || v.duration || 0;
			const clamped = Math.min(Math.max(0, targetSec), maxD > 0 ? maxD : targetSec);
			v.currentTime = clamped;
			setCurrentTime(clamped);
			if (toastLabel) {
				flashGestureHud({ type: "jump", label: toastLabel });
			}
		},
		[duration, flashGestureHud]
	);

	const seekBy = useCallback(
		(deltaSec: number) => {
			const v = videoRef.current;
			if (!v) return;
			const target = Math.min(Math.max(0, v.currentTime + deltaSec), duration || v.duration || 0);
			v.currentTime = target;
			setCurrentTime(target);
			flashGestureHud({
				type: "jump",
				label: `${deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`} · ${formatDuration(target)}`,
			});
		},
		[duration, flashGestureHud]
	);

	const currentVideoIndex = useMemo(
		() => (entry ? videoPlaylist.findIndex((v) => v.id === entry.id) : -1),
		[entry, videoPlaylist]
	);

	const handlePrevVideo = useCallback(() => {
		if (!onSelectVideo || videoPlaylist.length === 0) {
			seekBy(-10);
			return;
		}
		if (currentTimeRef.current > 4 || videoPlaylist.length <= 1) {
			seekTo(0, "Restarted · 0:00");
			return;
		}
		onSelectVideo(videoPlaylist[currentVideoIndex > 0 ? currentVideoIndex - 1 : videoPlaylist.length - 1]);
	}, [onSelectVideo, videoPlaylist, currentVideoIndex, seekBy, seekTo]);

	const handleNextVideo = useCallback(() => {
		if (!onSelectVideo || videoPlaylist.length <= 1) {
			seekBy(10);
			return;
		}
		onSelectVideo(videoPlaylist[(Math.max(0, currentVideoIndex) + 1) % videoPlaylist.length]);
	}, [onSelectVideo, videoPlaylist, currentVideoIndex, seekBy]);

	const togglePlayPauseRef = useRef(togglePlayPause);
	togglePlayPauseRef.current = togglePlayPause;
	const seekToRef = useRef(seekTo);
	seekToRef.current = seekTo;
	const seekByRef = useRef(seekBy);
	seekByRef.current = seekBy;
	const handlePrevVideoRef = useRef(handlePrevVideo);
	handlePrevVideoRef.current = handlePrevVideo;
	const handleNextVideoRef = useRef(handleNextVideo);
	handleNextVideoRef.current = handleNextVideo;

	const tryCaptureVideoFrameArtwork = useCallback(() => {
		if (videoArtworkDataUrl) return;
		const captured = captureVideoThumbnailDataUrl(videoRef.current);
		if (captured) setVideoArtworkDataUrl(captured);
	}, [videoArtworkDataUrl]);

	useEffect(() => {
		if (!entry) return;
		setActiveMediaSessionOwner("video");
		const displayName = entry.name.replace(/\.[^.]+$/, "");
		const effDur =
			durationRef.current > 0
				? durationRef.current
				: videoRef.current?.duration && Number.isFinite(videoRef.current.duration)
					? videoRef.current.duration
					: entry.durationSec || 0;
		const effPos = videoRef.current?.currentTime ?? currentTimeRef.current ?? 0;

		void syncAndroidMediaNotification({
			title: displayName,
			artist: "<unknown>",
			album: "Fang of Justice",
			isPlaying,
			isFavorite: isVideoFavorite,
			durationSec: effDur,
			positionSec: effPos,
			playbackRate: effectivePlaybackRate,
			artworkDataUrl: videoArtworkDataUrl,
			isVideo: true,
		});
	}, [entry, isPlaying, isVideoFavorite, duration, videoArtworkDataUrl, effectivePlaybackRate]);

	const mutedRef = useRef(muted);
	mutedRef.current = muted;
	const volumeRef = useRef(volume);
	volumeRef.current = volume;

	useEffect(() => {
		if (!entry) return;
		setActiveMediaSessionOwner("video");

		const onPlayCmd = () => {
			const v = videoRef.current;
			if (!v) return;
			wantAutoPlayRef.current = true;
			const ctx = audioCtxRef.current;
			if (ctx?.state === "suspended") ctx.resume().catch(() => {});
			v.play()
				.then(() => setIsPlaying(true))
				.catch(() => setIsPlaying(false));
		};
		const onPauseCmd = () => {
			const v = videoRef.current;
			if (!v) return;
			wantAutoPlayRef.current = false;
			v.pause();
			setIsPlaying(false);
		};
		const onSeekCmd = (sec: number) => {
			const v = videoRef.current;
			if (!v) return;
			const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : durationRef.current;
			const clamped = Math.max(0, maxD > 0 ? Math.min(maxD, sec) : sec);
			v.currentTime = clamped;
			setCurrentTime(clamped);
			updateAndroidMediaPosition(maxD, clamped, !v.paused, v.playbackRate || 1);
		};
		const onStopCmd = () => {
			const v = videoRef.current;
			if (v) {
				wantAutoPlayRef.current = false;
				v.pause();
			}
			setIsPlaying(false);
			clearAndroidMediaNotification();
			onCloseRef.current();
		};
		const onFavCmd = () => {
			const active = entryRef.current;
			if (!active) return;
			setIsVideoFavorite((prev) => {
				const next = !prev;
				saveVideoFavorite(active.id, next);
				return next;
			});
		};

		if ("mediaSession" in navigator) {
			const safeSetHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
				try {
					navigator.mediaSession.setActionHandler(action, handler);
				} catch {}
			};
			safeSetHandler("play", onPlayCmd);
			safeSetHandler("pause", onPauseCmd);
			safeSetHandler("previoustrack", () => handlePrevVideoRef.current());
			safeSetHandler("nexttrack", () => handleNextVideoRef.current());
			safeSetHandler("stop", onStopCmd);
			safeSetHandler("seekbackward", (d) => seekByRef.current(-(d.seekOffset || 10)));
			safeSetHandler("seekforward", (d) => seekByRef.current(d.seekOffset || 10));
			safeSetHandler("seekto", (d) => {
				if (typeof d.seekTime === "number") onSeekCmd(d.seekTime);
			});
		}

		const unsubNative = subscribeNativeMediaActions({
			onPlay: onPlayCmd,
			onPause: onPauseCmd,
			onPrev: () => handlePrevVideoRef.current(),
			onNext: () => handleNextVideoRef.current(),
			onFavorite: onFavCmd,
			onSeekTo: onSeekCmd,
			onStop: onStopCmd,
			onFocusPause: () => {
				const v = videoRef.current;
				if (v && !v.paused) {
					pausedByFocusRef.current = true;
					onPauseCmd();
				}
			},
			onFocusRegain: () => {
				const v = videoRef.current;
				if (pausedByFocusRef.current && v && v.paused) {
					pausedByFocusRef.current = false;
					onPlayCmd();
				}
			},
			onFocusDuck: (ducking) => {
				const v = videoRef.current;
				if (v) v.volume = ducking ? Math.min(v.volume, 0.25) : mutedRef.current ? 0 : volumeRef.current;
			},
		});

		const unsubScreen = subscribeNativeScreenState(({ screenOn, idleMs }) => {
			if (screenOn) return;
			const behavior = loadAudioEngineSettings().screenOffBehavior ?? "pause-inactive";
			if (behavior === "keep-playing") return;
			if (behavior === "pause-always" || idleMs >= 14000) {
				const v = videoRef.current;
				if (v && !v.paused) {
					onPauseCmd();
				}
			}
		});

		return () => {
			unsubScreen();
			unsubNative();
			clearAndroidMediaNotification();
			setActiveMediaSessionOwner("audio");
		};
	}, [entry]);

	const applyDecoderModeChange = useCallback(
		(next: DecoderMode) => {
			setDecoderMode(next);
			if (next === "HW+") {
				if (audioBoost === 1) setAudioBoost(1.35);
				showPlayerToast("HW+ Decoder (Hardware + Audio Boost)");
			} else if (next === "SW") {
				setAudioBoost(1);
				showPlayerToast("SW Universal FFmpeg Decoder");
				if (entry && universalFallbackAttemptRef.current !== "force-transcode") {
					universalFallbackAttemptRef.current = "force-transcode";
					runUniversalDecode(entry, { forceTranscode: true });
				}
			} else {
				setAudioBoost(1);
				showPlayerToast("HW Decoder (Hardware Acceleration)");
				if (entry && !shouldPreferUniversalDecodeFirst(entry) && universalFallbackAttemptRef.current !== "none") {
					if (universalAbortRef.current) {
						universalAbortRef.current.abort();
						universalAbortRef.current = null;
					}
					abortActiveUniversalVideoJob();
					universalFallbackAttemptRef.current = "none";
					setTranscodeProgress(null);
					setActiveCodecInfo(null);
					startNativeDirectStream(entry, () => false);
				}
			}
		},
		[audioBoost, entry, runUniversalDecode, showPlayerToast, startNativeDirectStream]
	);

	const handleCycleDecoder = () => {
		applyDecoderModeChange(decoderMode === "HW" ? "HW+" : decoderMode === "HW+" ? "SW" : "HW");
	};

	const handleCycleAspect = () => {
		const next = ASPECT_ORDER[(ASPECT_ORDER.indexOf(aspectMode) + 1) % ASPECT_ORDER.length];
		setAspectMode(next);
		showPlayerToast(
			`Screen: ${{
				fit: "Fit to Screen",
				fill: "Crop / Fill",
				"16:9": "16:9 Widescreen",
				"4:3": "4:3 Classic",
				stretch: "Stretch",
			}[next]}`
		);
	};

	const handleToggleFullscreen = useCallback(async () => {
		try {
			if (document.fullscreenElement) {
				await document.exitFullscreen();
			} else if (containerRef.current?.requestFullscreen) {
				await containerRef.current.requestFullscreen();
			}
		} catch {
			// Fullscreen rejected or unsupported
		}
	}, []);

	const handleCaptureScreenshot = useCallback(() => {
		const v = videoRef.current;
		if (!v || v.videoWidth === 0 || v.videoHeight === 0) {
			showPlayerToast("Wait for video frame to load");
			return;
		}
		try {
			const canvas = document.createElement("canvas");
			canvas.width = v.videoWidth;
			canvas.height = v.videoHeight;
			const ctx = canvas.getContext("2d");
			if (!ctx) return;
			ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
			const dataUrl = canvas.toDataURL("image/png");
			const a = document.createElement("a");
			const stamp = formatDuration(v.currentTime).replace(/:/g, "-");
			const base = (entry?.name || "video").replace(/\.[^.]+$/, "");
			a.href = dataUrl;
			a.download = `${base}_${stamp}.png`;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			setShutterFlash(true);
			window.setTimeout(() => setShutterFlash(false), 180);
			showPlayerToast(`Saved screenshot (${stamp})`);
		} catch {
			showPlayerToast("Screenshot unavailable for this stream");
		}
	}, [entry, showPlayerToast]);

	const handleAddBookmark = useCallback(
		async (customLabel?: string) => {
			if (!entry) return;
			const t = Math.max(0, Math.round((videoRef.current?.currentTime || currentTime) * 10) / 10);
			const nextBm: VideoBookmark = {
				id: `vbm:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
				videoId: entry.id,
				timeSec: t,
				label: (customLabel || bookmarkDraftLabel).trim() || `Scene at ${formatDuration(t)}`,
				createdAt: Date.now(),
			};
			const updated = [...bookmarks, nextBm].sort((a, b) => a.timeSec - b.timeSec);
			setBookmarks(updated);
			setBookmarkDraftLabel("");
			await saveVideoBookmarks(entry.id, updated);
			showPlayerToast(`Saved bookmark at ${formatDuration(t)}`);
		},
		[entry, currentTime, bookmarkDraftLabel, bookmarks, showPlayerToast]
	);

	const handleDeleteBookmark = useCallback(
		async (bmId: string) => {
			if (!entry) return;
			const updated = bookmarks.filter((b) => b.id !== bmId);
			setBookmarks(updated);
			await saveVideoBookmarks(entry.id, updated);
			showPlayerToast("Removed bookmark");
		},
		[entry, bookmarks, showPlayerToast]
	);

	const handleQuickAbStep = useCallback(() => {
		const t = Math.max(0, videoRef.current?.currentTime || currentTime);
		if (abLoop.a === null) {
			setAbLoop({ a: t, b: null, active: false });
			showPlayerToast(`A-B Loop: Start A set at ${formatDuration(t)}`);
		} else if (abLoop.b === null || !abLoop.active) {
			if (t <= abLoop.a + 0.5) {
				showPlayerToast("Point B must be after Point A");
				return;
			}
			setAbLoop({ a: abLoop.a, b: t, active: true });
			seekTo(abLoop.a);
			showPlayerToast(`A-B Loop Active (${formatDuration(abLoop.a)} – ${formatDuration(t)})`);
		} else {
			setAbLoop({ a: null, b: null, active: false });
			showPlayerToast("A-B Loop Cleared");
		}
	}, [abLoop, currentTime, seekTo, showPlayerToast]);

	const handleToggleRotation = async () => {
		const next: RotationMode = rotationMode === "auto" ? "landscape" : rotationMode === "landscape" ? "portrait" : "auto";
		setRotationMode(next);
		try {
			const orientation = screen.orientation as ScreenOrientation & {
				lock?: (orientation: string) => Promise<void>;
				unlock?: () => void;
			};
			if (next === "auto") {
				orientation?.unlock?.();
			} else if (typeof orientation?.lock === "function") {
				if (!document.fullscreenElement && containerRef.current?.requestFullscreen) {
					await containerRef.current.requestFullscreen().catch(() => {});
				}
				await orientation.lock(next).catch(() => {});
			}
		} catch {
			// Ignore unsupported lock
		}
		showPlayerToast(
			next === "auto" ? "Rotation: Auto" : next === "landscape" ? "Rotation: Landscape" : "Rotation: Portrait"
		);
	};

	const handleTogglePiP = async () => {
		const v = videoRef.current;
		if (!v) return;
		try {
			if (document.pictureInPictureElement) {
				await document.exitPictureInPicture();
				return;
			}
			if (typeof v.requestPictureInPicture === "function") {
				await v.requestPictureInPicture();
				showPlayerToast("Picture-in-Picture active");
				return;
			}
		} catch {
			// Fallback to mini background mode
		}
		setBackgroundAudioMode(true);
		showPlayerToast("Switched to compact mini window");
	};

	const handleCast = async () => {
		const v = videoRef.current as (HTMLVideoElement & { remote?: { prompt?: () => Promise<void> } }) | null;
		if (v?.remote && typeof v.remote.prompt === "function") {
			try {
				await v.remote.prompt();
				return;
			} catch {
				// Ignore remote prompt cancel
			}
		}
		showPlayerToast("Use device Cast / Wireless Display to mirror this screen");
	};

	const handleUploadSubtitles = async (files: FileList) => {
		if (!entry) return;
		const incoming: SubtitleTrack[] = [];
		for (const file of Array.from(files)) {
			try {
				const rawText = await file.text();
				if (parseSubtitleText(rawText, file.name).length === 0) {
					showPlayerToast(`No subtitle lines found in "${file.name}"`);
					continue;
				}
				incoming.push({
					id: `sub:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
					videoId: entry.id,
					label: formatSubtitleFileLabel(file.name),
					fileName: file.name,
					rawText,
					format: detectSubtitleFormat(rawText, file.name),
					createdAt: Date.now(),
				});
			} catch {
				showPlayerToast(`Could not read "${file.name}"`);
			}
		}
		if (incoming.length === 0) return;
		const updated = [...incoming, ...uploadedSubtitles];
		setUploadedSubtitles(updated);
		setActiveSubtitleId(incoming[0].id);
		await saveVideoSubtitles(entry.id, updated);
		showPlayerToast(
			`Loaded subtitle "${incoming[0].label}" (${parseSubtitleText(incoming[0].rawText, incoming[0].fileName).length} lines)`
		);
	};

	const handleDeleteUploadedSubtitle = async (subId: string) => {
		if (!entry) return;
		const next = uploadedSubtitles.filter((s) => s.id !== subId);
		setUploadedSubtitles(next);
		if (activeSubtitleId === subId) setActiveSubtitleId(next[0]?.id || null);
		await saveVideoSubtitles(entry.id, next);
		showPlayerToast("Removed subtitle track");
	};

	const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (activeSheet) return;
		if (screenLocked) {
			revealHud();
			return;
		}
		const targetEl = e.target as HTMLElement | null;
		if (targetEl?.closest('button, input, [data-hud-interactive="true"]')) return;

		activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (activePointersRef.current.size === 2) {
			if (holdSpeedTimerRef.current) {
				window.clearTimeout(holdSpeedTimerRef.current);
				holdSpeedTimerRef.current = null;
			}
			gestureDragRef.current.active = false;
			const pts = Array.from(activePointersRef.current.values());
			const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
			pinchStartRef.current = { dist: Math.max(10, dist), startZoom: videoZoom };
			return;
		}

		gestureDragRef.current = {
			active: true,
			startX: e.clientX,
			startY: e.clientY,
			startTime: videoRef.current?.currentTime || currentTime,
			startBrightness: pictureGrade.brightness,
			startVolume: volume,
			mode: "none",
			previewTime: videoRef.current?.currentTime || currentTime,
		};

		if (holdSpeedTimerRef.current) window.clearTimeout(holdSpeedTimerRef.current);
		holdSpeedTimerRef.current = window.setTimeout(() => {
			if (
				gestureDragRef.current.active &&
				gestureDragRef.current.mode === "none" &&
				activePointersRef.current.size === 1 &&
				isPlaying
			) {
				gestureDragRef.current.mode = "hold-2x";
				setHoldBoost2x(true);
				flashGestureHud({ type: "speed", label: "2.0× Speed" }, 0);
			}
		}, 420);
	};

	const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (activePointersRef.current.has(e.pointerId)) {
			activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
		}
		if (activePointersRef.current.size === 2 && pinchStartRef.current) {
			const pts = Array.from(activePointersRef.current.values());
			const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
			const nextZoom = Math.min(2.5, Math.max(1, pinchStartRef.current.startZoom * (dist / pinchStartRef.current.dist)));
			const snapped = Number(nextZoom.toFixed(2));
			setVideoZoom(snapped);
			flashGestureHud({ type: "zoom", label: `Zoom ${Math.round(snapped * 100)}%` }, 0);
			return;
		}

		const g = gestureDragRef.current;
		if (!g.active || screenLocked || activeSheet || g.mode === "hold-2x") return;
		const dx = e.clientX - g.startX;
		const dy = e.clientY - g.startY;
		const rect = containerRef.current?.getBoundingClientRect();
		const width = rect?.width || viewport.w;
		const height = rect?.height || viewport.h;
		if (g.mode === "none") {
			if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
			if (holdSpeedTimerRef.current) {
				window.clearTimeout(holdSpeedTimerRef.current);
				holdSpeedTimerRef.current = null;
			}
			if (Math.abs(dx) > Math.abs(dy) * 1.25) g.mode = "seek";
			else g.mode = (g.startX - (rect?.left || 0)) / width < 0.45 ? "brightness" : "volume";
		}
		if (g.mode === "brightness") {
			const delta = -dy / Math.max(180, height * 0.55);
			const nextB = Math.min(1.4, Math.max(0.15, g.startBrightness + delta));
			setPictureGrade((p) => ({ ...p, preset: "standard", brightness: Number(nextB.toFixed(2)) }));
			flashGestureHud(
				{
					type: "brightness",
					label: `Brightness ${Math.round(nextB * 100)}%`,
					pct: Math.round(((nextB - 0.15) / 1.25) * 100),
				},
				0
			);
		} else if (g.mode === "volume") {
			const delta = -dy / Math.max(180, height * 0.55);
			const nextV = Math.min(1, Math.max(0, g.startVolume + delta));
			setMuted(nextV === 0);
			setVolume(nextV);
			flashGestureHud(
				{
					type: "volume",
					label: `Volume ${Math.round(nextV * 100)}%`,
					pct: Math.round(nextV * 100),
				},
				0
			);
		} else if (g.mode === "seek") {
			const total = duration || videoRef.current?.duration || 0;
			if (total > 0) {
				const deltaSec = (dx / Math.max(240, width)) * Math.min(120, Math.max(40, total * 0.35));
				const preview = Math.min(total, Math.max(0, g.startTime + deltaSec));
				g.previewTime = preview;
				const diff = Math.round(preview - g.startTime);
				flashGestureHud(
					{
						type: "seek",
						label: `${formatDuration(preview)} (${diff >= 0 ? `+${diff}s` : `${diff}s`})`,
					},
					0
				);
			}
		}
	};

	const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		activePointersRef.current.delete(e.pointerId);
		if (activePointersRef.current.size < 2 && pinchStartRef.current) {
			pinchStartRef.current = null;
			flashGestureHud({ type: "zoom", label: `Zoom ${Math.round(videoZoom * 100)}%` }, 700);
		}
		if (holdSpeedTimerRef.current) {
			window.clearTimeout(holdSpeedTimerRef.current);
			holdSpeedTimerRef.current = null;
		}
		if (holdBoost2x) {
			setHoldBoost2x(false);
			setGestureHud(null);
		}

		const g = gestureDragRef.current;
		if (!g.active) return;
		gestureDragRef.current.active = false;
		if (g.mode === "hold-2x") return;

		if (g.mode === "seek") {
			if (videoRef.current) {
				videoRef.current.currentTime = g.previewTime;
				setCurrentTime(g.previewTime);
			}
			flashGestureHud({ type: "seek", label: formatDuration(g.previewTime) }, 750);
			return;
		}
		if (g.mode === "brightness" || g.mode === "volume") {
			flashGestureHud(
				{
					type: g.mode,
					label:
						g.mode === "brightness"
							? `Brightness ${Math.round(pictureGrade.brightness * 100)}%`
							: `Volume ${Math.round(volume * 100)}%`,
					pct:
						g.mode === "brightness"
							? Math.round(((pictureGrade.brightness - 0.15) / 1.25) * 100)
							: Math.round(volume * 100),
				},
				750
			);
			return;
		}
		if (screenLocked || activeSheet) return;
		const rect = containerRef.current?.getBoundingClientRect();
		const width = rect?.width || viewport.w;
		const relX = (e.clientX - (rect?.left || 0)) / width;
		const side = relX < 0.33 ? "left" : relX > 0.67 ? "right" : "center";
		const now = performance.now();
		if (side !== "center" && tapTrackerRef.current.side === side && now - tapTrackerRef.current.time < 280) {
			tapTrackerRef.current.time = 0;
			seekBy(side === "left" ? -10 : 10);
			setDoubleTapFeedback(side);
			window.setTimeout(() => setDoubleTapFeedback(null), 550);
			return;
		}
		tapTrackerRef.current = { time: now, side };
		if (hudVisible) setHudVisible(false);
		else revealHud();
	};

	useEffect(() => {
		if (!entry) return;
		const onKeyDown = (e: KeyboardEvent) => {
			const activeEl = document.activeElement as HTMLElement | null;
			if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA")) return;

			if (e.key === "Escape") {
				if (activeSheet) setActiveSheet(null);
				else onClose();
			} else if (e.key === " " || e.key.toLowerCase() === "k") {
				e.preventDefault();
				togglePlayPause();
			} else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
				e.preventDefault();
				seekBy(-10);
			} else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
				e.preventDefault();
				seekBy(10);
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				setVolume((prev) => {
					const nv = Math.min(1, Number((prev + 0.1).toFixed(2)));
					setMuted(false);
					flashGestureHud({ type: "volume", label: `Volume ${Math.round(nv * 100)}%`, pct: Math.round(nv * 100) });
					return nv;
				});
			} else if (e.key === "ArrowDown") {
				e.preventDefault();
				setVolume((prev) => {
					const nv = Math.max(0, Number((prev - 0.1).toFixed(2)));
					setMuted(nv === 0);
					flashGestureHud({ type: "volume", label: `Volume ${Math.round(nv * 100)}%`, pct: Math.round(nv * 100) });
					return nv;
				});
			} else if (e.key.toLowerCase() === "f") {
				e.preventDefault();
				void handleToggleFullscreen();
			} else if (e.key.toLowerCase() === "m") {
				e.preventDefault();
				setMuted((m) => {
					showPlayerToast(!m ? "Muted" : "Unmuted");
					return !m;
				});
			} else if (e.key.toLowerCase() === "c") {
				e.preventDefault();
				if (allSubtitles.length > 0) {
					setActiveSubtitleId((cur) => {
						const next = cur ? null : allSubtitles[0].id;
						showPlayerToast(next ? "Subtitles: On" : "Subtitles: Off");
						return next;
					});
				} else {
					setActiveSheet("subtitles");
				}
			} else if (e.key.toLowerCase() === "s") {
				e.preventDefault();
				handleCaptureScreenshot();
			} else if (e.key.toLowerCase() === "b") {
				e.preventDefault();
				void handleAddBookmark();
			} else if (e.key === "[") {
				e.preventDefault();
				setSpeed((s) => {
					const ns = Math.max(0.25, Number((s - 0.25).toFixed(2)));
					showPlayerToast(`Speed: ${ns}×`);
					return ns;
				});
			} else if (e.key === "]") {
				e.preventDefault();
				setSpeed((s) => {
					const ns = Math.min(3, Number((s + 0.25).toFixed(2)));
					showPlayerToast(`Speed: ${ns}×`);
					return ns;
				});
			} else if (/^[0-9]$/.test(e.key)) {
				const total = duration || videoRef.current?.duration || 0;
				if (total > 0) {
					e.preventDefault();
					const pct = Number(e.key) * 0.1;
					seekTo(total * pct, `${Number(e.key) * 10}% · ${formatDuration(total * pct)}`);
				}
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		entry,
		activeSheet,
		onClose,
		togglePlayPause,
		seekBy,
		seekTo,
		duration,
		flashGestureHud,
		handleToggleFullscreen,
		allSubtitles,
		showPlayerToast,
		handleCaptureScreenshot,
		handleAddBookmark,
	]);

	if (!entry) return null;

	const isViewportPortrait = viewport.h > viewport.w;
	const stageStyle: CSSProperties | undefined =
		(rotationMode === "landscape" && isViewportPortrait) || (rotationMode === "portrait" && !isViewportPortrait)
			? {
					width: `${viewport.h}px`,
					height: `${viewport.w}px`,
					position: "fixed",
					top: "50%",
					left: "50%",
					transform: "translate(-50%, -50%) rotate(90deg)",
				}
			: undefined;

	const videoAspectClass =
		aspectMode === "fill"
			? "h-full w-full object-cover"
			: aspectMode === "stretch"
				? "h-full w-full object-fill"
				: aspectMode === "16:9"
					? "aspect-video max-h-full max-w-full w-full object-fill"
					: aspectMode === "4:3"
						? "aspect-[4/3] max-h-full max-w-full object-fill"
						: "max-h-full max-w-full h-full w-full object-contain";

	const displayTitle = entry.name.replace(/\.[^.]+$/, "");
	const effectiveTime = currentTime;
	const effectiveDuration = duration > 0 ? duration : 0;

	const cssFilterString = [
		pictureGrade.brightness > 1 ? `brightness(${pictureGrade.brightness})` : "",
		Math.abs(pictureGrade.contrast - 1) > 0.01 ? `contrast(${pictureGrade.contrast})` : "",
		Math.abs(pictureGrade.saturation - 1) > 0.01 ? `saturate(${pictureGrade.saturation})` : "",
		pictureGrade.warmth > 0.01 ? `sepia(${pictureGrade.warmth})` : "",
	]
		.filter(Boolean)
		.join(" ");

	const videoTransformString = [
		decoderMode !== "SW" ? "translate3d(0,0,0)" : "",
		videoZoom > 1.01 ? `scale(${videoZoom})` : "",
		mirrorFlip ? "scaleX(-1)" : "",
	]
		.filter(Boolean)
		.join(" ");

	const progressMap = loadVideoProgressMapSync();

	const resBadgeText =
		videoDims.w > 0 && videoDims.h > 0
			? Math.max(videoDims.w, videoDims.h) >= 3800 || Math.min(videoDims.w, videoDims.h) >= 2100
				? "4K"
				: Math.max(videoDims.w, videoDims.h) >= 2500
					? "2K"
					: `${Math.min(videoDims.w, videoDims.h)}p`
			: "";

	return (
		<>
			<div
				ref={containerRef}
				role="dialog"
				aria-modal={!backgroundAudioMode}
				aria-label={displayTitle}
				onPointerDown={handleStagePointerDown}
				onPointerMove={handleStagePointerMove}
				onPointerUp={handleStagePointerUp}
				onPointerCancel={handleStagePointerUp}
				style={backgroundAudioMode ? undefined : stageStyle}
				className={
					backgroundAudioMode
						? "pointer-events-none fixed bottom-0 right-0 h-px w-px overflow-hidden opacity-0"
						: "fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black text-white select-none touch-none"
				}
			>
				{videoUrl ? (
					<video
						key={entry.id}
						ref={videoRef}
						src={videoUrl}
						preload="auto"
						autoPlay
						playsInline
						style={{
							filter: cssFilterString || undefined,
							transform: videoTransformString || undefined,
							willChange: decoderMode !== "SW" || videoZoom > 1 ? "transform" : undefined,
							backfaceVisibility: "hidden",
						}}
						onLoadedMetadata={(e) => {
							const v = e.currentTarget;
							const vidDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
							if (vidDur > 0) setDuration(vidDur);
							setVideoDims({ w: v.videoWidth || 0, h: v.videoHeight || 0 });
							setIsBuffering(false);
							setPlaybackError(null);
							v.playbackRate = effectivePlaybackRate;

							if (entry && restoredResumeForIdRef.current !== entry.id && vidDur > 8) {
								restoredResumeForIdRef.current = entry.id;
								const saved = loadVideoProgressMapSync()[entry.id];
								if (saved && saved.currentTime >= 3 && saved.currentTime < vidDur - 3) {
									v.currentTime = saved.currentTime;
									setCurrentTime(saved.currentTime);
									setResumePromptSec(saved.currentTime);
									if (resumeBannerTimerRef.current) window.clearTimeout(resumeBannerTimerRef.current);
									resumeBannerTimerRef.current = window.setTimeout(() => {
										setResumePromptSec(null);
									}, 6000);
								}
							}
							updateAndroidMediaPosition(vidDur || duration, v.currentTime || 0, !v.paused, effectivePlaybackRate);
						}}
						onDurationChange={(e) => {
							const v = e.currentTarget;
							if (Number.isFinite(v.duration) && v.duration > 0) {
								setDuration(v.duration);
								updateAndroidMediaPosition(v.duration, v.currentTime || 0, !v.paused, effectivePlaybackRate);
							}
						}}
						onLoadedData={(e) => {
							const v = e.currentTarget;
							if (Number.isFinite(v.duration) && v.duration > 0 && duration <= 0) {
								setDuration(v.duration);
							}
							tryCaptureVideoFrameArtwork();
						}}
						onWaiting={() => setIsBuffering(true)}
						onCanPlay={(e) => {
							const v = e.currentTarget;
							if (Number.isFinite(v.duration) && v.duration > 0 && duration <= 0) {
								setDuration(v.duration);
							}
							tryCaptureVideoFrameArtwork();
							setIsBuffering(false);
							setPlaybackError(null);
							if (wantAutoPlayRef.current && v.paused) {
								v.play()
									.then(() => {
										setIsPlaying(true);
									})
									.catch(() => {
										wantAutoPlayRef.current = false;
										setIsPlaying(false);
										setHudVisible(true);
										showPlayerToast("Tap Play to start video");
									});
							}
						}}
						onSeeked={(e) => {
							const v = e.currentTarget;
							const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
							setCurrentTime(v.currentTime);
							tryCaptureVideoFrameArtwork();
							updateAndroidMediaPosition(d, v.currentTime, !v.paused, effectivePlaybackRate);
						}}
						onTimeUpdate={(e) => {
							const v = e.currentTarget;
							const t = v.currentTime;
							const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
							if (Number.isFinite(v.duration) && v.duration > 0 && Math.abs(v.duration - duration) > 0.4) {
								setDuration(v.duration);
							}

							// A-B Loop enforcement
							if (abLoop.active && abLoop.a !== null && abLoop.b !== null && t >= abLoop.b) {
								v.currentTime = abLoop.a;
								setCurrentTime(abLoop.a);
								updateAndroidMediaPosition(d, abLoop.a, !v.paused, effectivePlaybackRate);
								return;
							}

							if (entry && d > 0 && Math.abs(t - lastSavedProgressSecRef.current) >= 2.5) {
								lastSavedProgressSecRef.current = t;
								flushProgressSave(entry.id, t, d, false);
							}

							const nowMs = performance.now();
							if (nowMs - lastMediaPosSyncRef.current >= 950) {
								lastMediaPosSyncRef.current = nowMs;
								updateAndroidMediaPosition(d, t, !v.paused, effectivePlaybackRate);
							}
							if (
								hudVisible ||
								Boolean(activeSubtitleTrack) ||
								backgroundAudioMode ||
								abLoop.active ||
								nowMs - lastTimeUpdateRef.current >= 950
							) {
								lastTimeUpdateRef.current = nowMs;
								setCurrentTime(t);
							}
						}}
						onPlay={(e) => {
							const v = e.currentTarget;
							const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
							setIsPlaying(true);
							setIsBuffering(false);
							setPlaybackError(null);
							updateAndroidMediaPosition(d, v.currentTime || 0, true, effectivePlaybackRate);
						}}
						onPause={(e) => {
							setIsPlaying(false);
							const v = e.currentTarget;
							const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
							updateAndroidMediaPosition(d, v.currentTime || 0, false, effectivePlaybackRate);
							if (entry && d > 0) {
								flushProgressSave(entry.id, v.currentTime, d, true);
							}
						}}
						onError={() => {
							if (!entry) return;
							if (universalFallbackAttemptRef.current === "none") {
								universalFallbackAttemptRef.current = "remux-or-auto";
								runUniversalDecode(entry, {
									forceTranscode: false,
									reasonToast: "Switched to Universal Codec Engine",
								});
								return;
							}
							if (universalFallbackAttemptRef.current === "remux-or-auto") {
								if (entry.size > 367001600) {
									setIsBuffering(false);
									setIsPlaying(false);
									setHudVisible(true);
									setPlaybackError(
										`This browser cannot hardware-decode the video stream (such as 10-bit x265/HEVC), and ${formatBytes(entry.size)} is too large to software re-encode inside browser memory.`
									);
									return;
								}
								universalFallbackAttemptRef.current = "force-transcode";
								runUniversalDecode(entry, {
									forceTranscode: true,
									reasonToast: "Software decoded for compatibility",
								});
								return;
							}
							setIsBuffering(false);
							setIsPlaying(false);
							setHudVisible(true);
							setPlaybackError("This video format or audio codec could not be decoded in the built-in player.");
						}}
						onEnded={() => {
							if (entry) {
								const d = videoRef.current?.duration || duration;
								if (d > 0) flushProgressSave(entry.id, d, d);
							}
							if (sleepMode === "end-of-video") {
								setSleepMode("off");
								setIsPlaying(false);
								setHudVisible(true);
								showPlayerToast("Paused at end of video (Sleep Timer)");
								return;
							}
							if (!loopVideo) {
								if (autoPlayNext && videoPlaylist.length > 1 && onSelectVideo) {
									handleNextVideo();
								} else {
									setIsPlaying(false);
									setHudVisible(true);
								}
							}
						}}
						className={videoAspectClass}
					/>
				) : transcodeProgress ? null : (
					<p className="font-mono text-xs text-zinc-400">Loading video...</p>
				)}

				{transcodeProgress && !playbackError && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
					>
						<div className="w-full max-w-xs space-y-3.5 rounded-2xl border border-zinc-800 bg-[#141418] p-5 text-center shadow-2xl">
							<div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-sky-500/15">
								<LoaderCircle className="h-5 w-5 animate-spin text-sky-400" />
							</div>
							<div className="space-y-1">
								<p className="text-sm font-semibold text-white">
									{transcodeProgress.stage === "loading"
										? "Starting Universal Decoder"
										: transcodeProgress.stage === "probing"
											? "Detecting Video Codec"
											: transcodeProgress.stage === "remuxing"
												? `Remuxing ${transcodeProgress.codecLabel}`
												: `Decoding ${transcodeProgress.codecLabel}`}
								</p>
								<p className="font-mono text-[11px] tabular-nums text-zinc-400">
									{transcodeProgress.progress > 0 ? `${transcodeProgress.progress}%` : "Preparing..."}
								</p>
							</div>
							<div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
								<div
									className="h-full rounded-full transition-all duration-200"
									style={{
										width: `${Math.min(100, Math.max(4, transcodeProgress.progress))}%`,
										backgroundColor: accentColor,
									}}
								/>
							</div>
							{entry.nativePath && (
								<button
									type="button"
									onClick={() => void openNativeVideoExternal(entry.nativePath!)}
									className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
								>
									<ExternalLink className="h-3.5 w-3.5" />
									<span>Open in System Player</span>
								</button>
							)}
						</div>
					</div>
				)}

				{isBuffering && !transcodeProgress && !playbackError && (
					<div className="pointer-events-none absolute inset-0 z-25 flex items-center justify-center">
						<div className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/75 px-4 py-2 text-xs font-medium text-white backdrop-blur-md">
							<LoaderCircle className="h-4 w-4 animate-spin text-sky-400" />
							<span>Buffering...</span>
						</div>
					</div>
				)}

				{playbackError && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-35 flex items-center justify-center bg-black/85 p-6"
					>
						<div className="w-full max-w-sm space-y-4 rounded-2xl border border-zinc-800 bg-[#141418] p-5 text-center shadow-2xl">
							<p className="font-display text-base font-semibold text-white">Video Playback Issue</p>
							<p className="text-xs leading-relaxed text-zinc-400">{playbackError}</p>
							<div className="flex flex-col gap-2">
								{entry.nativePath && (
									<button
										type="button"
										onClick={() => void openNativeVideoExternal(entry.nativePath!)}
										className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 text-sm font-semibold text-zinc-950 hover:bg-sky-400"
									>
										<ExternalLink className="h-4 w-4" />
										<span>Open in System Video Player</span>
									</button>
								)}
								<button
									type="button"
									onClick={() => {
										universalFallbackAttemptRef.current = "force-transcode";
										runUniversalDecode(entry, { forceTranscode: true });
									}}
									className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-100 hover:bg-zinc-800"
								>
									Retry Universal Software Decode
								</button>
							</div>
						</div>
					</div>
				)}

				{/* Brightness scrim for values below 1.0 */}
				{pictureGrade.brightness < 0.99 && (
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-75"
						style={{ opacity: Math.min(0.82, (1 - pictureGrade.brightness) * 0.85) }}
					/>
				)}
				{shutterFlash && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 bg-white/70" />}

				{doubleTapFeedback && (
					<div
						aria-hidden="true"
						className={`pointer-events-none absolute top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-1 rounded-2xl bg-black/60 px-5 py-3 text-white backdrop-blur-sm ${
							doubleTapFeedback === "left" ? "left-8" : "right-8"
						}`}
					>
						{doubleTapFeedback === "left" ? (
							<SkipBack className="h-6 w-6 text-sky-400" />
						) : (
							<SkipForward className="h-6 w-6 text-sky-400" />
						)}
						<span className="font-mono text-xs font-bold tabular-nums">
							{doubleTapFeedback === "left" ? "-10s" : "+10s"}
						</span>
					</div>
				)}

				{gestureHud && (
					<div className="pointer-events-none absolute top-1/2 left-1/2 z-40 flex min-w-[164px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 rounded-2xl border border-white/15 bg-black/80 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
						<div className="flex items-center gap-2 text-xs font-semibold">
							{gestureHud.type === "brightness" && <Sun className="h-4 w-4 text-amber-300" />}
							{gestureHud.type === "volume" &&
								(volume === 0 ? (
									<VolumeX className="h-4 w-4 text-red-400" />
								) : (
									<Volume2 className="h-4 w-4 text-sky-400" />
								))}
							{gestureHud.type === "zoom" && <ZoomIn className="h-4 w-4 text-sky-400" />}
							{gestureHud.type === "speed" && <SkipForward className="h-4 w-4 text-sky-400" />}
							<span className="font-mono tabular-nums">{gestureHud.label}</span>
						</div>
						{typeof gestureHud.pct === "number" && (
							<div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
								<div
									className={`h-full rounded-full ${
										gestureHud.type === "brightness" ? "bg-amber-400" : "bg-sky-400"
									}`}
									style={{ width: `${Math.min(100, Math.max(0, gestureHud.pct))}%` }}
								/>
							</div>
						)}
					</div>
				)}

				{/* Resume Prompt Banner */}
				{resumePromptSec !== null && !playbackError && (
					<div
						data-hud-interactive="true"
						className="absolute bottom-32 left-4 z-35 flex items-center gap-3 rounded-xl border border-white/15 bg-black/85 px-3.5 py-2 text-xs text-white shadow-xl backdrop-blur-md sm:left-6"
					>
						<span className="font-medium tabular-nums text-zinc-200">
							Resumed from {formatDuration(resumePromptSec)}
						</span>
						<button
							type="button"
							onClick={() => {
								seekTo(0, "Restarted · 0:00");
								setResumePromptSec(null);
							}}
							className="min-h-[32px] whitespace-nowrap rounded-lg bg-white/15 px-2.5 text-[11px] font-semibold text-sky-300 hover:bg-white/25"
						>
							Start Over
						</button>
						<button
							type="button"
							onClick={() => setResumePromptSec(null)}
							aria-label="Dismiss resume notice"
							className="text-zinc-400 hover:text-white"
						>
							<X className="h-3.5 w-3.5" />
						</button>
					</div>
				)}

				{/* Active Subtitle Cues */}
				{activeSubtitleTrack && activeCues.length > 0 && (
					<div
						aria-live="polite"
						className={`pointer-events-none absolute inset-x-4 z-20 flex justify-center text-center transition-all duration-200 ${
							hudVisible && !screenLocked ? "bottom-32" : subtitleElevated ? "bottom-16" : "bottom-6"
						}`}
					>
						<div className="max-w-2xl space-y-1">
							{activeCues.map((cue) => (
								<p
									key={cue.id}
									className={`inline-block whitespace-pre-line rounded-lg bg-black/70 px-3 py-1 font-semibold leading-snug text-white [text-shadow:0_2px_6px_rgba(0,0,0,0.95)] ${
										subtitleSize === "sm"
											? "text-xs sm:text-sm"
											: subtitleSize === "lg"
												? "text-lg sm:text-2xl"
												: "text-sm sm:text-lg"
									}`}
								>
									{cue.text}
								</p>
							))}
						</div>
					</div>
				)}

				{toastMsg && (
					<div className="pointer-events-none absolute top-20 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-xl border border-white/15 bg-black/85 px-4 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
						{toastMsg}
					</div>
				)}

				{screenLocked && lockHintVisible && (
					<button
						type="button"
						data-hud-interactive="true"
						onClick={() => {
							setScreenLocked(false);
							setLockHintVisible(false);
							setHudVisible(true);
							showPlayerToast("Screen unlocked");
						}}
						aria-label="Unlock video controls"
						className="absolute bottom-7 left-5 z-40 flex min-h-[44px] items-center gap-2 rounded-xl border border-white/25 bg-black/80 px-4 text-xs font-semibold text-white shadow-xl backdrop-blur-md hover:bg-black/95"
					>
						<Lock className="h-4 w-4 text-sky-400" />
						<span className="whitespace-nowrap">Tap to Unlock</span>
					</button>
				)}

				{!screenLocked && hudVisible && (
					<>
						{/* Top Cinema Bar */}
						<div
							data-hud-interactive="true"
							className="absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/90 via-black/55 to-transparent px-3 pt-3 pb-7 sm:px-5"
						>
							<div className="flex items-center justify-between gap-2">
								<div className="flex min-w-0 flex-1 items-center gap-2.5">
									<button
										type="button"
										onClick={onClose}
										aria-label="Close video player"
										className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										<ArrowLeft className="h-5 w-5" />
									</button>
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-semibold tracking-tight text-white sm:text-base">
											{displayTitle}
										</p>
										<p className="truncate font-mono text-[11px] tabular-nums text-zinc-300">
											{[
												resBadgeText,
												activeCodecInfo ? activeCodecInfo.label.split(" ")[0] : null,
												hwAccelStatus?.hardwareAccelerated && decoderMode !== "SW" ? "HW" : decoderMode,
												videoPlaylist.length > 1 ? `${currentVideoIndex + 1} / ${videoPlaylist.length}` : null,
												sleepMode === "countdown"
													? `Sleep ${formatShortCountdown(sleepRemainingSec)}`
													: sleepMode === "end-of-video"
														? "Sleep at end"
														: null,
											]
												.filter(Boolean)
												.join(" · ")}
										</p>
									</div>
								</div>

								<div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
									{videoPlaylist.length > 1 && (
										<button
											type="button"
											onClick={() => setActiveSheet("playlist")}
											aria-label="Up Next Playlist"
											title="Up Next Queue"
											className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
										>
											<ListVideo className="h-5 w-5" />
										</button>
									)}
									<button
										type="button"
										onClick={() => setActiveSheet("picture")}
										aria-label="Picture & Color Grading"
										title="Picture & Zoom"
										className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
											pictureGrade.preset !== "standard" || videoZoom > 1.01 || mirrorFlip
												? "bg-sky-500/25 text-sky-300"
												: "text-white hover:bg-white/15"
										}`}
									>
										<Sparkles className="h-5 w-5" />
									</button>
									<button
										type="button"
										onClick={() => setActiveSheet("audio")}
										aria-label="Audio & Equalizer"
										title="Audio & 5-Band EQ"
										className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
											eqPreset !== "normal" || audioBoost > 1 ? "bg-sky-500/25 text-sky-300" : "text-white hover:bg-white/15"
										}`}
									>
										<Music className="h-5 w-5" />
									</button>
									<button
										type="button"
										onClick={() => setActiveSheet("subtitles")}
										aria-label="Subtitles & upload subtitle file"
										title="Subtitles (.srt, .vtt, .ass)"
										className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
											activeSubtitleTrack ? "bg-sky-500/25 text-sky-300" : "text-white hover:bg-white/15"
										}`}
									>
										<Captions className="h-5 w-5" />
									</button>
									<button
										type="button"
										onClick={handleCycleDecoder}
										aria-label={`Decoder mode ${decoderMode}`}
										title="Switch Decoder (HW / HW+ / SW)"
										className="flex h-11 min-w-[44px] items-center justify-center rounded-xl px-2 font-mono text-xs font-bold tracking-wider text-white hover:bg-white/15"
									>
										{decoderMode}
									</button>
									<button
										type="button"
										onClick={() => setActiveSheet("menu")}
										aria-label="More video options"
										title="More Options"
										className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										<EllipsisVertical className="h-5 w-5" />
									</button>
								</div>
							</div>

							{/* Quick Action Toolbar */}
							<div className="mt-2 flex items-center gap-2 overflow-x-auto no-scrollbar px-1">
								<button
									type="button"
									onClick={() => setActiveSheet("audio")}
									aria-label="Equalizer & Sound"
									title="Equalizer & Boost"
									className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-black/55 px-3 text-xs font-medium text-white backdrop-blur-md hover:bg-white/20"
								>
									<SlidersHorizontal className="h-4 w-4" />
									<span className="hidden whitespace-nowrap sm:inline">EQ</span>
								</button>
								<button
									type="button"
									onClick={() => setActiveSheet("speed")}
									aria-label={`Playback speed ${speed}x`}
									title="Speed & A-B Loop"
									className="flex h-10 min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-black/55 px-2.5 font-mono text-xs font-bold tabular-nums text-white backdrop-blur-md hover:bg-white/20"
								>
									{speed}×
								</button>
								<button
									type="button"
									onClick={handleQuickAbStep}
									aria-label="A-B Section Loop"
									title="Repeat A-B Segment"
									className={`flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 font-mono text-xs font-semibold backdrop-blur-md transition-colors ${
										abLoop.active
											? "border border-sky-400/50 bg-sky-500/30 text-sky-200"
											: abLoop.a !== null
												? "border border-amber-400/40 bg-amber-500/25 text-amber-200"
												: "bg-black/55 text-white hover:bg-white/20"
									}`}
								>
									<Repeat className="h-3.5 w-3.5" />
									<span className="whitespace-nowrap">
										{abLoop.active ? "A-B On" : abLoop.a !== null ? "Set B" : "A-B"}
									</span>
								</button>
								<button
									type="button"
									onClick={() => setActiveSheet("bookmarks")}
									aria-label="Video Bookmarks"
									title="Bookmarks & Scenes"
									className={`flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium backdrop-blur-md transition-colors ${
										bookmarks.length > 0 ? "bg-sky-500/25 text-sky-200" : "bg-black/55 text-white hover:bg-white/20"
									}`}
								>
									<Bookmark className="h-4 w-4" />
									<span className="whitespace-nowrap tabular-nums">
										{bookmarks.length > 0 ? `Marks (${bookmarks.length})` : "Bookmarks"}
									</span>
								</button>
								{quickToolsExpanded && (
									<>
										<button
											type="button"
											onClick={handleCaptureScreenshot}
											aria-label="Capture video screenshot"
											title="Screenshot Frame (S)"
											className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/55 text-white backdrop-blur-md hover:bg-white/20"
										>
											<Camera className="h-4 w-4" />
										</button>
										<button
											type="button"
											onClick={() => {
												setBackgroundAudioMode(true);
												showPlayerToast("Playing audio in background");
											}}
											aria-label="Play audio in background"
											title="Background Audio-Only"
											className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/55 text-white backdrop-blur-md hover:bg-white/20"
										>
											<Headphones className="h-4 w-4" />
										</button>
										<button
											type="button"
											onClick={() => void handleToggleRotation()}
											aria-label="Rotate screen orientation"
											title={`Rotate (${rotationMode})`}
											className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl backdrop-blur-md transition-colors ${
												rotationMode !== "auto" ? "bg-sky-500/35 text-sky-300" : "bg-black/55 text-white hover:bg-white/20"
											}`}
										>
											<RotateCw className="h-4 w-4" />
										</button>
										<button
											type="button"
											onClick={() => {
												setMirrorFlip((m) => {
													showPlayerToast(!m ? "Mirror Flip: On" : "Mirror Flip: Off");
													return !m;
												});
											}}
											aria-label="Mirror video horizontally"
											title="Mirror Flip"
											className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl backdrop-blur-md transition-colors ${
												mirrorFlip ? "bg-sky-500/35 text-sky-300" : "bg-black/55 text-white hover:bg-white/20"
											}`}
										>
											<FlipHorizontal2 className="h-4 w-4" />
										</button>
										<button
											type="button"
											onClick={() => {
												setLoopVideo((l) => {
													const next = !l;
													showPlayerToast(next ? "Loop Video: On" : "Loop Video: Off");
													return next;
												});
											}}
											aria-label="Toggle loop"
											title="Loop Video"
											className={`flex h-10 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-medium backdrop-blur-md transition-colors ${
												loopVideo ? "bg-sky-500/35 text-sky-200" : "bg-black/55 text-white hover:bg-white/20"
											}`}
										>
											<Repeat className="h-3.5 w-3.5" />
											<span className="whitespace-nowrap">Loop</span>
										</button>
									</>
								)}
								<button
									type="button"
									onClick={() => setQuickToolsExpanded((v) => !v)}
									aria-label={quickToolsExpanded ? "Collapse quick tools" : "Expand quick tools"}
									className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/55 text-white backdrop-blur-md hover:bg-white/20"
								>
									<ChevronRight className={`h-4 w-4 transition-transform ${quickToolsExpanded ? "rotate-180" : ""}`} />
								</button>
							</div>
						</div>

						{/* Bottom Cinema Control Dock */}
						<div
							data-hud-interactive="true"
							className="absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/95 via-black/65 to-transparent px-4 pt-9 pb-4 sm:px-6"
						>
							<div className="flex items-center gap-3">
								<span className="w-14 shrink-0 font-mono text-xs font-medium tabular-nums text-white">
									{formatDuration(effectiveTime)}
								</span>
								<div className="relative flex-1">
									{/* Bookmark & A-B Loop markers rendered cleanly on track */}
									{effectiveDuration > 0 && (
										<div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-1.5 -translate-y-1/2">
											{abLoop.a !== null && abLoop.b !== null && abLoop.b > abLoop.a && (
												<div
													className="absolute inset-y-0 rounded-full bg-amber-400/70"
													style={{
														left: `${Math.min(100, (abLoop.a / effectiveDuration) * 100)}%`,
														width: `${Math.max(1, ((abLoop.b - abLoop.a) / effectiveDuration) * 100)}%`,
													}}
												/>
											)}
											{bookmarks.map((bm) => (
												<div
													key={bm.id}
													title={`${bm.label} (${formatDuration(bm.timeSec)})`}
													className="absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 shadow"
													style={{ left: `${Math.min(99.5, Math.max(0.5, (bm.timeSec / effectiveDuration) * 100))}%` }}
												/>
											))}
										</div>
									)}
									<SteadyScrubber
										value={Math.min(effectiveTime, effectiveDuration || 1)}
										min={0}
										max={effectiveDuration > 0 ? effectiveDuration : 1}
										step={0.25}
										ariaLabel="Video progress"
										accentColor={accentColor}
										onChange={(nextTime) => {
											if (videoRef.current) videoRef.current.currentTime = nextTime;
											setCurrentTime(nextTime);
											updateAndroidMediaPosition(
												effectiveDuration,
												nextTime,
												!(videoRef.current?.paused ?? !isPlaying),
												effectivePlaybackRate
											);
											scheduleHudAutoHide();
										}}
									/>
								</div>
								<span className="w-14 shrink-0 text-right font-mono text-xs font-medium tabular-nums text-zinc-200">
									{formatDuration(effectiveDuration)}
								</span>
							</div>

							<div className="mt-2 flex items-center justify-between gap-2">
								<div className="flex items-center gap-1">
									<button
										type="button"
										onClick={() => {
											setScreenLocked(true);
											setLockHintVisible(true);
											if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
											hudTimerRef.current = window.setTimeout(() => setLockHintVisible(false), 1800);
										}}
										aria-label="Lock screen controls"
										title="Lock Screen"
										className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										<LockOpen className="h-5 w-5" />
									</button>
									<button
										type="button"
										onClick={() => void handleAddBookmark()}
										aria-label="Quick Bookmark Current Time"
										title="Add Bookmark (B)"
										className="hidden h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15 sm:flex"
									>
										<BookmarkPlus className="h-5 w-5" />
									</button>
								</div>

								<div className="flex items-center gap-3 sm:gap-7">
									<button
										type="button"
										onClick={handlePrevVideo}
										aria-label={videoPlaylist.length > 1 ? "Previous video" : "Rewind 10 seconds"}
										className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										<SkipBack className="h-6 w-6 fill-white" />
									</button>
									<button
										type="button"
										onClick={togglePlayPause}
										aria-label={isPlaying ? "Pause video" : "Play video"}
										className="flex h-13 w-13 items-center justify-center rounded-2xl bg-white/15 text-white transition-colors hover:bg-white/25"
									>
										{isPlaying ? <Pause className="h-7 w-7 fill-white" /> : <Play className="ml-0.5 h-7 w-7 fill-white" />}
									</button>
									<button
										type="button"
										onClick={handleNextVideo}
										aria-label={videoPlaylist.length > 1 ? "Next video" : "Forward 10 seconds"}
										className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										<SkipForward className="h-6 w-6 fill-white" />
									</button>
								</div>

								<div className="flex items-center gap-1 sm:gap-1.5">
									<button
										type="button"
										onClick={handleCycleAspect}
										aria-label={`Aspect ratio ${aspectMode}`}
										title={`Screen Fit: ${aspectMode.toUpperCase()}`}
										className="flex h-11 items-center gap-1 rounded-xl px-2.5 text-white hover:bg-white/15"
									>
										<Maximize className="h-5 w-5" />
										<span className="hidden font-mono text-[10px] uppercase sm:inline">{aspectMode}</span>
									</button>
									<button
										type="button"
										onClick={() => void handleTogglePiP()}
										aria-label="Picture in Picture"
										title="Picture-in-Picture / Mini Window"
										className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										<PictureInPicture2 className="h-5 w-5" />
									</button>
									<button
										type="button"
										onClick={() => void handleToggleFullscreen()}
										aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
										title="Fullscreen (F)"
										className="flex h-11 w-11 items-center justify-center rounded-xl text-white hover:bg-white/15"
									>
										{isFullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
									</button>
								</div>
							</div>
						</div>
					</>
				)}

				{/* Subtitles Sheet */}
				{activeSheet === "subtitles" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-3">
								<div className="flex items-center gap-2">
									<Captions className="h-5 w-5 text-sky-400" />
									<h3 className="font-display text-base font-semibold text-white">Subtitles</h3>
								</div>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									aria-label="Close subtitles"
									className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800 hover:text-white"
								>
									<X className="h-5 w-5" />
								</button>
							</div>
							<div className="mt-4 space-y-4">
								<button
									type="button"
									onClick={() => subtitleInputRef.current?.click()}
									className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 text-sm font-semibold text-zinc-950 transition-colors hover:bg-sky-400"
								>
									<Upload className="h-4 w-4" />
									<span>Upload Subtitle (.srt, .vtt, .ass, .ssa)</span>
								</button>
								<div className="space-y-1.5">
									<p className="text-xs font-semibold text-zinc-400">Subtitle Tracks</p>
									<button
										type="button"
										onClick={() => setActiveSubtitleId(null)}
										className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3.5 text-sm ${
											activeSubtitleId === null
												? "border-sky-500/50 bg-sky-500/15 text-sky-200"
												: "border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"
										}`}
									>
										<span>Off (No subtitles)</span>
										{activeSubtitleId === null && <Check className="h-4 w-4 text-sky-400" />}
									</button>
									{allSubtitles.map((sub) => {
										const selected = activeSubtitleId === sub.id;
										const isUploaded = !sub.id.startsWith("dev:");
										return (
											<div
												key={sub.id}
												className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-3 py-1.5 ${
													selected
														? "border-sky-500/50 bg-sky-500/15 text-sky-100"
														: "border-zinc-800 bg-zinc-950 text-zinc-200"
												}`}
											>
												<button
													type="button"
													onClick={() => setActiveSubtitleId(sub.id)}
													className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
												>
													<div className="min-w-0">
														<p className="truncate text-sm font-medium">{sub.label}</p>
														<p className="font-mono text-[11px] text-zinc-400">
															{(sub.format || "srt").toUpperCase()} · {isUploaded ? "Uploaded" : "Device folder"}
														</p>
													</div>
													{selected && <Check className="h-4 w-4 shrink-0 text-sky-400" />}
												</button>
												{isUploaded && (
													<button
														type="button"
														onClick={() => void handleDeleteUploadedSubtitle(sub.id)}
														aria-label={`Delete ${sub.label}`}
														className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
													>
														<Trash2 className="h-3.5 w-3.5" />
													</button>
												)}
											</div>
										);
									})}
								</div>
								<div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
									<div className="flex items-center justify-between">
										<span className="text-xs font-medium text-zinc-300">Timing Sync</span>
										<div className="flex items-center gap-1.5">
											<button
												type="button"
												onClick={() => setSubtitleDelaySec((d) => Number((d - 0.5).toFixed(1)))}
												className="min-h-[34px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800"
											>
												-0.5s
											</button>
											<button
												type="button"
												onClick={() => setSubtitleDelaySec(0)}
												className="min-h-[34px] min-w-[54px] rounded-lg px-2 text-center font-mono text-xs tabular-nums text-sky-300"
											>
												{subtitleDelaySec >= 0 ? `+${subtitleDelaySec}s` : `${subtitleDelaySec}s`}
											</button>
											<button
												type="button"
												onClick={() => setSubtitleDelaySec((d) => Number((d + 0.5).toFixed(1)))}
												className="min-h-[34px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800"
											>
												+0.5s
											</button>
										</div>
									</div>
									<div className="flex items-center justify-between">
										<span className="text-xs font-medium text-zinc-300">Text Size</span>
										<div className="flex items-center gap-1">
											{(["sm", "md", "lg"] as const).map((sz) => (
												<button
													key={sz}
													type="button"
													onClick={() => setSubtitleSize(sz)}
													className={`min-h-[34px] rounded-lg px-2.5 text-xs font-medium uppercase ${
														subtitleSize === sz
															? "bg-sky-500 text-zinc-950"
															: "border border-zinc-800 bg-zinc-900 text-zinc-300"
													}`}
												>
													{sz}
												</button>
											))}
										</div>
									</div>
									<button
										type="button"
										onClick={() => setSubtitleElevated((v) => !v)}
										className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-200"
									>
										<span>Position</span>
										<span className="font-mono text-sky-300">{subtitleElevated ? "Elevated" : "Bottom"}</span>
									</button>
								</div>
							</div>
						</div>
					</div>
				)}

				{/* Speed & A-B Loop Sheet */}
				{activeSheet === "speed" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-3">
								<h3 className="font-display text-base font-semibold text-white">Speed & Section Loop</h3>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
								>
									<X className="h-5 w-5" />
								</button>
							</div>

							<div className="space-y-3">
								<div className="flex items-center justify-between text-xs">
									<span className="text-zinc-400">Fine Speed Control</span>
									<span className="font-mono font-bold tabular-nums text-sky-300">{speed.toFixed(2)}×</span>
								</div>
								<SteadyScrubber
									value={speed}
									min={0.25}
									max={3}
									step={0.05}
									ariaLabel="Fine playback speed"
									accentColor={accentColor}
									onChange={(val) => setSpeed(Number(val.toFixed(2)))}
								/>
								<div className="grid grid-cols-5 gap-2">
									{PLAYBACK_SPEEDS.map((s) => (
										<button
											key={s}
											type="button"
											onClick={() => setSpeed(s)}
											className={`min-h-[42px] rounded-xl font-mono text-xs font-bold tabular-nums transition-colors ${
												Math.abs(speed - s) < 0.01
													? "bg-sky-500 text-zinc-950"
													: "border border-zinc-800 bg-zinc-950 text-zinc-200 hover:bg-zinc-800"
											}`}
										>
											{s}×
										</button>
									))}
								</div>
								<p className="text-[11px] text-zinc-400">Tip: Press and hold anywhere on the video for temporary 2.0× playback.</p>
							</div>

							<div className="space-y-2.5 border-t border-zinc-800 pt-3">
								<div className="flex items-center justify-between">
									<span className="text-xs font-semibold text-white">A-B Segment Repeat</span>
									<span className="font-mono text-xs tabular-nums text-zinc-400">
										{abLoop.a !== null ? formatDuration(abLoop.a) : "--:--"} –{" "}
										{abLoop.b !== null ? formatDuration(abLoop.b) : "--:--"}
									</span>
								</div>
								<div className="grid grid-cols-3 gap-2">
									<button
										type="button"
										onClick={() => {
											const t = videoRef.current?.currentTime || currentTime;
											setAbLoop((prev) => ({
												a: t,
												b: prev.b !== null && prev.b > t + 0.5 ? prev.b : null,
												active: prev.b !== null && prev.b > t + 0.5,
											}));
											showPlayerToast(`Point A set at ${formatDuration(t)}`);
										}}
										className="min-h-[42px] rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-white hover:bg-zinc-800"
									>
										Set Point A
									</button>
									<button
										type="button"
										onClick={() => {
											const t = videoRef.current?.currentTime || currentTime;
											const aStart = abLoop.a ?? 0;
											if (t <= aStart + 0.5) {
												showPlayerToast("Point B must be after Point A");
												return;
											}
											setAbLoop({ a: aStart, b: t, active: true });
											seekTo(aStart);
											showPlayerToast("A-B Loop Active");
										}}
										className={`min-h-[42px] rounded-xl px-3 text-xs font-semibold ${
											abLoop.active
												? "bg-sky-500 text-zinc-950"
												: "border border-zinc-700 bg-zinc-900 text-white hover:bg-zinc-800"
										}`}
									>
										Set Point B
									</button>
									<button
										type="button"
										onClick={() => {
											setAbLoop({ a: null, b: null, active: false });
											showPlayerToast("Cleared A-B Loop");
										}}
										className="min-h-[42px] rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-white"
									>
										Clear
									</button>
								</div>
							</div>
						</div>
					</div>
				)}

				{/* Picture & Zoom Sheet */}
				{activeSheet === "picture" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-3">
								<div className="flex items-center gap-2">
									<Sparkles className="h-5 w-5 text-sky-400" />
									<h3 className="font-display text-base font-semibold text-white">Picture, Color & Zoom</h3>
								</div>
								<div className="flex items-center gap-1">
									<button
										type="button"
										onClick={() => {
											setPictureGrade(DEFAULT_PICTURE_GRADE);
											setVideoZoom(1);
											setMirrorFlip(false);
											showPlayerToast("Reset picture adjustments");
										}}
										className="flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
									>
										<RotateCcw className="h-3.5 w-3.5" />
										<span>Reset</span>
									</button>
									<button
										type="button"
										onClick={() => setActiveSheet(null)}
										className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
									>
										<X className="h-5 w-5" />
									</button>
								</div>
							</div>

							<div>
								<p className="mb-2 text-xs font-semibold text-zinc-400">Picture Profiles</p>
								<div className="grid grid-cols-3 gap-2">
									{(Object.keys(PICTURE_PRESETS) as PicturePresetId[]).map((pid) => (
										<button
											key={pid}
											type="button"
											onClick={() => setPictureGrade({ ...PICTURE_PRESETS[pid].grade })}
											className={`min-h-[42px] rounded-xl border px-2.5 text-xs font-medium ${
												pictureGrade.preset === pid
													? "border-sky-500/60 bg-sky-500/20 text-sky-200"
													: "border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"
											}`}
										>
											{PICTURE_PRESETS[pid].label}
										</button>
									))}
								</div>
							</div>

							<div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
								<div className="flex items-center gap-3">
									<span className="w-20 shrink-0 text-xs text-zinc-300">Brightness</span>
									<SteadyScrubber
										value={pictureGrade.brightness}
										min={0.15}
										max={1.4}
										step={0.02}
										ariaLabel="Picture Brightness"
										accentColor="#fbbf24"
										onChange={(val) => setPictureGrade((p) => ({ ...p, brightness: val }))}
									/>
									<span className="w-12 text-right font-mono text-xs tabular-nums text-zinc-300">
										{Math.round(pictureGrade.brightness * 100)}%
									</span>
								</div>
								<div className="flex items-center gap-3">
									<span className="w-20 shrink-0 text-xs text-zinc-300">Contrast</span>
									<SteadyScrubber
										value={pictureGrade.contrast}
										min={0.6}
										max={1.5}
										step={0.02}
										ariaLabel="Picture Contrast"
										accentColor={accentColor}
										onChange={(val) => setPictureGrade((p) => ({ ...p, contrast: val }))}
									/>
									<span className="w-12 text-right font-mono text-xs tabular-nums text-zinc-300">
										{Math.round(pictureGrade.contrast * 100)}%
									</span>
								</div>
								<div className="flex items-center gap-3">
									<span className="w-20 shrink-0 text-xs text-zinc-300">Color</span>
									<SteadyScrubber
										value={pictureGrade.saturation}
										min={0}
										max={1.7}
										step={0.02}
										ariaLabel="Color Saturation"
										accentColor="#ec4899"
										onChange={(val) => setPictureGrade((p) => ({ ...p, saturation: val }))}
									/>
									<span className="w-12 text-right font-mono text-xs tabular-nums text-zinc-300">
										{Math.round(pictureGrade.saturation * 100)}%
									</span>
								</div>
								<div className="flex items-center gap-3">
									<span className="w-20 shrink-0 text-xs text-zinc-300">Warmth</span>
									<SteadyScrubber
										value={pictureGrade.warmth}
										min={0}
										max={0.55}
										step={0.02}
										ariaLabel="Night Warmth Filter"
										accentColor="#f97316"
										onChange={(val) => setPictureGrade((p) => ({ ...p, warmth: val }))}
									/>
									<span className="w-12 text-right font-mono text-xs tabular-nums text-zinc-300">
										{Math.round((pictureGrade.warmth / 0.55) * 100)}%
									</span>
								</div>
							</div>

							<div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
								<div className="flex items-center gap-3">
									<span className="w-20 shrink-0 text-xs text-zinc-300">Zoom</span>
									<SteadyScrubber
										value={videoZoom}
										min={1}
										max={2.5}
										step={0.05}
										ariaLabel="Digital Video Zoom"
										accentColor={accentColor}
										onChange={setVideoZoom}
									/>
									<span className="w-12 text-right font-mono text-xs tabular-nums text-zinc-300">
										{Math.round(videoZoom * 100)}%
									</span>
								</div>
								<button
									type="button"
									onClick={() => setMirrorFlip((m) => !m)}
									className="flex min-h-[42px] w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-200"
								>
									<span className="flex items-center gap-2">
										<FlipHorizontal2 className="h-4 w-4 text-sky-400" />
										<span>Mirror Video Horizontally</span>
									</span>
									<span className="font-mono text-sky-300">{mirrorFlip ? "On" : "Off"}</span>
								</button>
							</div>
						</div>
					</div>
				)}

				{/* Audio & 5-Band EQ Sheet */}
				{activeSheet === "audio" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-3">
								<div className="flex items-center gap-2">
									<SlidersHorizontal className="h-5 w-5 text-sky-400" />
									<h3 className="font-display text-base font-semibold text-white">Audio, 5-Band EQ & Decoder</h3>
								</div>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
								>
									<X className="h-5 w-5" />
								</button>
							</div>

							<div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
								<div className="flex items-center gap-3">
									<Volume2 className="h-4 w-4 shrink-0 text-sky-400" />
									<SteadyScrubber
										value={volume}
										min={0}
										max={1}
										step={0.01}
										ariaLabel="Volume"
										accentColor={accentColor}
										onChange={(v) => {
											setMuted(v === 0);
											setVolume(v);
										}}
									/>
									<span className="w-11 text-right font-mono text-xs tabular-nums text-zinc-300">
										{Math.round(volume * 100)}%
									</span>
								</div>
								{decoderMode === "HW+" && (
									<div className="flex items-center gap-3">
										<span className="shrink-0 font-mono text-[10px] font-bold text-emerald-400">BOOST</span>
										<SteadyScrubber
											value={audioBoost}
											min={1}
											max={2.5}
											step={0.05}
											ariaLabel="HW+ Volume Boost"
											accentColor="#34d399"
											onChange={setAudioBoost}
										/>
										<span className="w-11 text-right font-mono text-xs tabular-nums text-emerald-300">
											{Math.round(audioBoost * 100)}%
										</span>
									</div>
								)}
							</div>

							<div>
								<p className="mb-2 text-xs font-semibold text-zinc-400">Equalizer Presets</p>
								<div className="grid grid-cols-3 gap-2">
									{(Object.keys(EQ_PRESETS) as Array<Exclude<EqPresetId, "custom">>).map((id) => (
										<button
											key={id}
											type="button"
											onClick={() => {
												setEqPreset(id);
												setCustomEqGains([...EQ_PRESETS[id].gains]);
											}}
											className={`min-h-[42px] rounded-xl border px-2.5 text-xs font-medium ${
												eqPreset === id
													? "border-sky-500/60 bg-sky-500/20 text-sky-200"
													: "border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"
											}`}
										>
											{EQ_PRESETS[id].label}
										</button>
									))}
									<button
										type="button"
										onClick={() => setEqPreset("custom")}
										className={`min-h-[42px] rounded-xl border px-2.5 text-xs font-medium ${
											eqPreset === "custom"
												? "border-sky-500/60 bg-sky-500/20 text-sky-200"
												: "border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"
										}`}
									>
										Custom
									</button>
								</div>
							</div>

							<div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
								<p className="text-xs font-semibold text-zinc-400">5-Band Equalizer</p>
								{EQ_BAND_LABELS.map((bandLabel, idx) => {
									const val = activeEqGains[idx] ?? 0;
									return (
										<div key={bandLabel} className="flex items-center gap-3">
											<span className="w-14 shrink-0 font-mono text-[11px] tabular-nums text-zinc-400">{bandLabel}</span>
											<SteadyScrubber
												value={val}
												min={-10}
												max={10}
												step={0.5}
												ariaLabel={`${bandLabel} equalizer band`}
												accentColor={accentColor}
												onChange={(nextDb) => {
													setEqPreset("custom");
													setCustomEqGains((prev) => {
														const base = [...(eqPreset === "custom" ? prev : activeEqGains)];
														base[idx] = nextDb;
														return base;
													});
												}}
											/>
											<span className="w-14 text-right font-mono text-[11px] tabular-nums text-zinc-300">
												{val > 0 ? `+${val}` : val} dB
											</span>
										</div>
									);
								})}
							</div>

							<div>
								<p className="mb-2 text-xs font-semibold text-zinc-400">Decoder Mode</p>
								<div className="grid grid-cols-3 gap-2">
									{(["HW", "HW+", "SW"] as const).map((mode) => (
										<button
											key={mode}
											type="button"
											onClick={() => applyDecoderModeChange(mode)}
											className={`min-h-[42px] rounded-xl border font-mono text-xs font-bold ${
												decoderMode === mode
													? "border-sky-500/60 bg-sky-500/20 text-sky-200"
													: "border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"
											}`}
										>
											{mode}
										</button>
									))}
								</div>
								{hwAccelStatus && (
									<p className="mt-2 font-mono text-[11px] text-zinc-400">
										Surface Accel:{" "}
										<span className={hwAccelStatus.hardwareAccelerated ? "text-emerald-300" : "text-amber-300"}>
											{hwAccelStatus.hardwareAccelerated ? "Active" : "Standard"}
										</span>
										{hwAccelStatus.supports4kHardwareDecoding ? " · 4K HW Ready" : ""}
									</p>
								)}
							</div>
						</div>
					</div>
				)}

				{/* Bookmarks Sheet */}
				{activeSheet === "bookmarks" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-3">
								<div className="flex items-center gap-2">
									<Bookmark className="h-5 w-5 text-sky-400" />
									<h3 className="font-display text-base font-semibold text-white">Video Bookmarks</h3>
								</div>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
								>
									<X className="h-5 w-5" />
								</button>
							</div>

							<form
								onSubmit={(e) => {
									e.preventDefault();
									void handleAddBookmark();
								}}
								className="flex items-center gap-2"
							>
								<input
									type="text"
									value={bookmarkDraftLabel}
									onChange={(e) => setBookmarkDraftLabel(e.target.value)}
									placeholder={`Label (default: Scene at ${formatDuration(currentTime)})`}
									className="min-h-[44px] flex-1 rounded-xl border border-zinc-800 bg-black/60 px-3 text-xs text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
								/>
								<button
									type="submit"
									className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-sky-400"
								>
									<BookmarkPlus className="h-4 w-4" />
									<span>Mark {formatDuration(currentTime)}</span>
								</button>
							</form>

							{bookmarks.length === 0 ? (
								<p className="py-8 text-center text-xs text-zinc-400">
									No bookmarks yet. Tap Mark above or press B while watching to save moments.
								</p>
							) : (
								<div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950">
									{bookmarks.map((bm) => (
										<div key={bm.id} className="flex min-h-[52px] items-center gap-2 px-3 py-2">
											<button
												type="button"
												onClick={() => {
													seekTo(bm.timeSec, `${bm.label} · ${formatDuration(bm.timeSec)}`);
													setActiveSheet(null);
												}}
												className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left hover:text-sky-300"
											>
												<span className="truncate text-sm font-medium text-white">{bm.label}</span>
												<span className="shrink-0 font-mono text-xs tabular-nums text-sky-300">
													{formatDuration(bm.timeSec)}
												</span>
											</button>
											<button
												type="button"
												onClick={() => void handleDeleteBookmark(bm.id)}
												aria-label={`Delete bookmark ${bm.label}`}
												className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
											>
												<Trash2 className="h-4 w-4" />
											</button>
										</div>
									))}
								</div>
							)}
						</div>
					</div>
				)}

				{/* Up Next Playlist Sheet */}
				{activeSheet === "playlist" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="flex max-h-[82dvh] w-full max-w-md flex-col rounded-t-3xl border border-zinc-800 bg-[#141418] text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
								<div>
									<h3 className="font-display text-base font-semibold text-white">Up Next Videos</h3>
									<p className="font-mono text-xs tabular-nums text-zinc-400">{videoPlaylist.length} videos in list</p>
								</div>
								<div className="flex items-center gap-2">
									<button
										type="button"
										onClick={() => setAutoPlayNext((v) => !v)}
										className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-medium ${
											autoPlayNext
												? "border-sky-500/50 bg-sky-500/20 text-sky-200"
												: "border-zinc-700 bg-zinc-900 text-zinc-400"
										}`}
									>
										Auto-Next: {autoPlayNext ? "On" : "Off"}
									</button>
									<button
										type="button"
										onClick={() => setActiveSheet(null)}
										className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
									>
										<X className="h-5 w-5" />
									</button>
								</div>
							</div>
							<div className="steady-scroll flex-1 divide-y divide-zinc-800/80 overflow-y-auto">
								{videoPlaylist.map((vid, idx) => {
									const isCurrent = vid.id === entry.id;
									const savedProg = progressMap[vid.id];
									const pct =
										savedProg && savedProg.duration > 0
											? Math.min(100, Math.round((savedProg.currentTime / savedProg.duration) * 100))
											: 0;
									return (
										<button
											key={vid.id}
											type="button"
											onClick={() => {
												if (!isCurrent && onSelectVideo) onSelectVideo(vid);
												setActiveSheet(null);
											}}
											className={`flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
												isCurrent ? "bg-sky-500/15" : "hover:bg-zinc-900"
											}`}
										>
											<span className="w-6 shrink-0 font-mono text-xs tabular-nums text-zinc-500">{idx + 1}</span>
											<div className="min-w-0 flex-1">
												<p className={`truncate text-sm font-medium ${isCurrent ? "text-sky-300" : "text-white"}`}>
													{vid.name.replace(/\.[^.]+$/, "")}
												</p>
												<p className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
													{[
														vid.extension.toUpperCase(),
														formatBytes(vid.size),
														pct > 0 && !isCurrent ? `${pct}% watched` : null,
													]
														.filter(Boolean)
														.join(" · ")}
												</p>
											</div>
											{isCurrent && <Play className="h-4 w-4 shrink-0 fill-sky-400 text-sky-400" />}
										</button>
									);
								})}
							</div>
						</div>
					</div>
				)}

				{/* Sleep Timer Sheet */}
				{activeSheet === "sleep" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="w-full max-w-sm space-y-4 rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-3">
								<div className="flex items-center gap-2">
									<Timer className="h-5 w-5 text-amber-400" />
									<h3 className="font-display text-base font-semibold text-white">Video Sleep Timer</h3>
								</div>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
								>
									<X className="h-5 w-5" />
								</button>
							</div>
							{sleepMode !== "off" && (
								<div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-center font-mono text-xs tabular-nums text-amber-200">
									{sleepMode === "end-of-video"
										? "Will pause when this video finishes"
										: `Pausing playback in ${formatShortCountdown(sleepRemainingSec)}`}
								</div>
							)}
							<div className="grid grid-cols-2 gap-2">
								{[15, 30, 45, 60].map((min) => (
									<button
										key={min}
										type="button"
										onClick={() => {
											setSleepMode("countdown");
											setSleepRemainingSec(min * 60);
											setActiveSheet(null);
											showPlayerToast(`Sleep timer set for ${min} min`);
										}}
										className="min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950 font-mono text-xs font-semibold text-white hover:bg-zinc-800"
									>
										{min} minutes
									</button>
								))}
								<button
									type="button"
									onClick={() => {
										setSleepMode("end-of-video");
										setSleepRemainingSec(0);
										setActiveSheet(null);
										showPlayerToast("Will pause at end of video");
									}}
									className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
										sleepMode === "end-of-video"
											? "border-amber-400/50 bg-amber-500/20 text-amber-200"
											: "border-zinc-800 bg-zinc-950 text-white hover:bg-zinc-800"
									}`}
								>
									End of Video
								</button>
								<button
									type="button"
									onClick={() => {
										setSleepMode("off");
										setSleepRemainingSec(0);
										setActiveSheet(null);
										showPlayerToast("Sleep timer off");
									}}
									className="min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-white"
								>
									Turn Off
								</button>
							</div>
						</div>
					</div>
				)}

				{/* More Menu Sheet */}
				{activeSheet === "menu" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-sm space-y-1.5 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-4 text-zinc-100 sm:rounded-2xl"
						>
							<div className="mb-2 flex items-center justify-between border-b border-zinc-800 px-1 pb-2.5">
								<p className="truncate text-sm font-semibold text-white">{displayTitle}</p>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
								>
									<X className="h-4 w-4" />
								</button>
							</div>
							<button
								type="button"
								onClick={() => setActiveSheet("picture")}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<Sparkles className="h-4 w-4 text-sky-400" />
									<span>Picture, Color & Zoom</span>
								</span>
								<span className="font-mono text-xs text-zinc-400">{PICTURE_PRESETS[pictureGrade.preset].label}</span>
							</button>
							<button
								type="button"
								onClick={() => setActiveSheet("subtitles")}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<Captions className="h-4 w-4 text-sky-400" />
									<span>Subtitles (.srt / .vtt / .ass)</span>
								</span>
								<span className="font-mono text-xs text-sky-300">{activeSubtitleTrack ? "On" : "Off"}</span>
							</button>
							<button
								type="button"
								onClick={() => setActiveSheet("audio")}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<SlidersHorizontal className="h-4 w-4 text-amber-400" />
									<span>Equalizer & Volume Boost</span>
								</span>
								<span className="font-mono text-xs text-zinc-400">
									{eqPreset === "custom" ? "Custom" : EQ_PRESETS[eqPreset].label}
								</span>
							</button>
							<button
								type="button"
								onClick={() => setActiveSheet("speed")}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<Play className="h-4 w-4 text-emerald-400" />
									<span>Speed & A-B Repeat</span>
								</span>
								<span className="font-mono text-xs tabular-nums text-zinc-400">{speed}×</span>
							</button>
							<button
								type="button"
								onClick={() => setActiveSheet("bookmarks")}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<Bookmark className="h-4 w-4 text-amber-300" />
									<span>Bookmarks & Scenes</span>
								</span>
								<span className="font-mono text-xs tabular-nums text-zinc-400">{bookmarks.length}</span>
							</button>
							<button
								type="button"
								onClick={() => setActiveSheet("sleep")}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<Timer className="h-4 w-4 text-amber-400" />
									<span>Sleep Timer</span>
								</span>
								<span className="font-mono text-xs text-zinc-400">
									{sleepMode === "off"
										? "Off"
										: sleepMode === "end-of-video"
											? "End"
											: formatShortCountdown(sleepRemainingSec)}
								</span>
							</button>
							<button
								type="button"
								onClick={() => {
									setLoopVideo((l) => !l);
									setActiveSheet(null);
								}}
								className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<span className="flex items-center gap-3">
									<Repeat className="h-4 w-4 text-violet-400" />
									<span>Loop Playback</span>
								</span>
								<span className="font-mono text-xs text-zinc-400">{loopVideo ? "On" : "Off"}</span>
							</button>
							<button
								type="button"
								onClick={() => {
									setActiveSheet(null);
									void handleCast();
								}}
								className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<Cast className="h-4 w-4 text-sky-400" />
								<span>Cast / Wireless Display</span>
							</button>
							<button
								type="button"
								onClick={() => {
									setActiveSheet(null);
									handleCaptureScreenshot();
								}}
								className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<Camera className="h-4 w-4 text-rose-400" />
								<span>Capture Frame Screenshot</span>
							</button>
							<button
								type="button"
								onClick={() => {
									setActiveSheet(null);
									setBackgroundAudioMode(true);
								}}
								className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<Headphones className="h-4 w-4 text-sky-400" />
								<span>Background Audio-Only Play</span>
							</button>
							{entry.nativePath && (
								<button
									type="button"
									onClick={() => {
										setActiveSheet(null);
										if (entry.nativePath) openNativeVideoExternal(entry.nativePath);
									}}
									className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-zinc-800"
								>
									<ExternalLink className="h-4 w-4 text-sky-400" />
									<span>Open in System Video Player</span>
								</button>
							)}
							<button
								type="button"
								onClick={() => setActiveSheet("info")}
								className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-sm hover:bg-zinc-800"
							>
								<Smartphone className="h-4 w-4 text-zinc-400" />
								<span>Video File Details</span>
							</button>
						</div>
					</div>
				)}

				{/* File Info Sheet */}
				{activeSheet === "info" && (
					<div
						data-hud-interactive="true"
						className="absolute inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
						onClick={() => setActiveSheet(null)}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="steady-scroll max-h-[85dvh] w-full max-w-sm space-y-3 overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#141418] p-5 text-zinc-100 sm:rounded-2xl"
						>
							<div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
								<h3 className="font-display text-base font-semibold text-white">File Info</h3>
								<button
									type="button"
									onClick={() => setActiveSheet(null)}
									className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800"
								>
									<X className="h-4 w-4" />
								</button>
							</div>
							<div className="space-y-2 text-xs">
								<p className="text-zinc-400">
									Name: <span className="text-zinc-100">{entry.name}</span>
								</p>
								<p className="text-zinc-400">
									Folder: <span className="text-zinc-100">{entry.folderPath || "Internal Storage"}</span>
								</p>
								<p className="text-zinc-400">
									Size: <span className="font-mono tabular-nums text-zinc-100">{formatBytes(entry.size)}</span>
								</p>
								<p className="text-zinc-400">
									Duration:{" "}
									<span className="font-mono tabular-nums text-zinc-100">{formatDuration(effectiveDuration)}</span>
								</p>
								<p className="text-zinc-400">
									Resolution:{" "}
									<span className="font-mono tabular-nums text-zinc-100">
										{videoRef.current?.videoWidth || videoDims.w || 0} ×{" "}
										{videoRef.current?.videoHeight || videoDims.h || 0}
									</span>
								</p>
								<p className="text-zinc-400">
									Decoder:{" "}
									<span
										className={`font-mono ${
											hwAccelStatus?.hardwareAccelerated && decoderMode !== "SW" ? "text-emerald-300" : "text-zinc-200"
										}`}
									>
										{decoderMode === "SW" || activeCodecInfo
											? activeCodecInfo?.pipeline === "SW-Remux"
												? "Universal Remux Engine"
												: "Universal Software Decoder (FFmpeg)"
											: hwAccelStatus?.hardwareAccelerated
												? "Hardware Accelerated"
												: "Standard Compositing"}
									</span>
								</p>
								{activeCodecInfo && (
									<p className="text-zinc-400">
										Active Codec: <span className="font-mono text-sky-300">{activeCodecInfo.label}</span>
									</p>
								)}
								<p className="text-zinc-400">
									Media Controller:{" "}
									<span className="font-mono text-sky-300">
										{mediaControllerStatus?.preferHardwareDecoder !== false && decoderMode !== "SW"
											? "High-Res HW Priority"
											: "Software Fallback"}
									</span>
								</p>
								<div className="mt-3 space-y-2 border-t border-zinc-800 pt-3">
									<p className="text-[11px] font-semibold text-zinc-400">Supported Video Codecs</p>
									{UNIVERSAL_CODEC_FAMILIES.map((group) => (
										<div key={group.title} className="space-y-0.5">
											<p className="text-[11px] font-semibold text-zinc-200">{group.title}</p>
											<p className="text-[11px] leading-relaxed text-zinc-400">{group.codecs.join(", ")}</p>
										</div>
									))}
								</div>
							</div>
						</div>
					</div>
				)}

				<input
					ref={subtitleInputRef}
					type="file"
					multiple
					accept=".srt,.vtt,.ass,.ssa,text/vtt,application/x-subrip,text/plain"
					className="hidden"
					onChange={(e) => {
						if (e.target.files && e.target.files.length > 0) void handleUploadSubtitles(e.target.files);
						e.target.value = "";
					}}
				/>
			</div>

			{backgroundAudioMode && (
				<div
					role="region"
					aria-label="Video playing in background audio mode"
					className="fixed right-4 bottom-16 left-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border bg-[#12141a]/95 px-3.5 py-2.5 text-white shadow-2xl backdrop-blur-md"
					style={{ borderColor: accentColor }}
				>
					<button
						type="button"
						onClick={() => setBackgroundAudioMode(false)}
						className="flex min-w-0 flex-1 items-center gap-3 text-left"
					>
						<div
							className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
							style={{ backgroundColor: "rgba(255,255,255,0.08)", color: accentColor }}
						>
							<Headphones className="h-5 w-5" />
						</div>
						<div className="min-w-0 flex-1">
							<p className="truncate text-xs font-semibold text-white">{displayTitle}</p>
							<p className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
								Background Audio · {formatDuration(effectiveTime)} / {formatDuration(effectiveDuration)}
							</p>
						</div>
					</button>
					<button
						type="button"
						onClick={togglePlayPause}
						aria-label={isPlaying ? "Pause" : "Play"}
						className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-950"
						style={{ backgroundColor: accentColor }}
					>
						{isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
					</button>
					<button
						type="button"
						onClick={() => setBackgroundAudioMode(false)}
						aria-label="Restore video screen"
						title="Restore Video"
						className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-700 text-zinc-200 hover:bg-zinc-800"
					>
						<Maximize2 className="h-4 w-4" />
					</button>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close background video"
						className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800 hover:text-white"
					>
						<X className="h-4 w-4" />
					</button>
				</div>
			)}
		</>
	);
};
