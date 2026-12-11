import { formatBytes, resolveEntryFile } from "../lib/fileSystem";
import { MAX_WALLPAPER_ROTATION_MINUTES, clampWallpaperIntervalMinutes } from "../lib/storage";
import type { FileEntry, Playlist, PlaylistWallpaperRule, TrackMetadata, WallpaperConfig, WallpaperFolder, WallpaperItem } from "../types";
import { SteadyScrubber } from "./SteadyScrubber";
import { Check, Clock, Disc3, Film, Folder, FolderPlus, ImagePlus, Layers, ListMusic, Music, Pencil, Play, Plus, RefreshCw, Shuffle, SkipForward, Trash2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

type IntervalUnit = "minutes" | "hours" | "days";

function formatIntervalLabel(totalMinutes: number): string {
	const clamped = clampWallpaperIntervalMinutes(totalMinutes, 1);
	if (clamped % 1440 === 0) {
		const days = clamped / 1440;
		return `${days} ${days === 1 ? "day" : "days"}`;
	}
	if (clamped % 60 === 0) {
		const hours = clamped / 60;
		return `${hours} ${hours === 1 ? "hour" : "hours"}`;
	}
	return `${clamped} ${clamped === 1 ? "minute" : "minutes"}`;
}

function splitMinutesToUnit(totalMinutes: number): { value: number; unit: IntervalUnit } {
	const clamped = clampWallpaperIntervalMinutes(totalMinutes, 1);
	if (clamped >= 1440 && clamped % 1440 === 0) return { value: clamped / 1440, unit: "days" };
	if (clamped >= 60 && clamped % 60 === 0) return { value: clamped / 60, unit: "hours" };
	return { value: clamped, unit: "minutes" };
}

function combineUnitToMinutes(value: number, unit: IntervalUnit): number {
	const safeVal = Number.isFinite(value) && value > 0 ? value : 1;
	const mult = unit === "days" ? 1440 : unit === "hours" ? 60 : 1;
	return clampWallpaperIntervalMinutes(Math.round(safeVal * mult), 1);
}

function formatCountdown(nextAtMs: number, nowMs: number): string {
	const diffSec = Math.max(0, Math.ceil((nextAtMs - nowMs) / 1000));
	if (diffSec < 60) return `${diffSec}s`;
	const diffMin = Math.ceil(diffSec / 60);
	if (diffMin < 60) return `${diffMin}m`;
	const hours = Math.floor(diffMin / 60);
	const mins = diffMin % 60;
	if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
	const days = Math.floor(hours / 24);
	const remHours = hours % 24;
	return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

const GLOBAL_PRESETS: Array<{ label: string; minutes: number }> = [
	{ label: "1m", minutes: 1 },
	{ label: "5m", minutes: 5 },
	{ label: "15m", minutes: 15 },
	{ label: "30m", minutes: 30 },
	{ label: "1h", minutes: 60 },
	{ label: "3h", minutes: 180 },
	{ label: "6h", minutes: 360 },
	{ label: "12h", minutes: 720 },
	{ label: "24h", minutes: 1440 },
	{ label: "7d", minutes: 7 * 1440 },
	{ label: "30d", minutes: MAX_WALLPAPER_ROTATION_MINUTES },
];

const PLAYLIST_HOUR_PRESETS: Array<{ label: string; minutes: number }> = [
	{ label: "1m", minutes: 1 },
	{ label: "30m", minutes: 30 },
	{ label: "1 hr", minutes: 60 },
	{ label: "2 hrs", minutes: 120 },
	{ label: "4 hrs", minutes: 240 },
	{ label: "6 hrs", minutes: 360 },
	{ label: "12 hrs", minutes: 720 },
	{ label: "24 hrs", minutes: 1440 },
	{ label: "7 days", minutes: 7 * 1440 },
	{ label: "30 days", minutes: MAX_WALLPAPER_ROTATION_MINUTES },
];

export const WallpaperStudio = ({
	wallpapers,
	wallpaperFolders = [],
	playlists = [],
	activePlaylistId = null,
	config,
	deviceMediaFiles,
	audioEntries = [],
	trackMetaMap = {},
	currentTrackId = null,
	onAddWallpaperFile,
	onUpdateConfig,
	onDeleteWallpaper,
	onCreateFolder,
	onRenameFolder,
	onDeleteFolder,
	onSetFolderWallpapers,
	onToggleWallpaperInFolder,
	onRotateNow,
}: {
	wallpapers: WallpaperItem[];
	wallpaperFolders?: WallpaperFolder[];
	playlists?: Playlist[];
	activePlaylistId?: string | null;
	config: WallpaperConfig;
	deviceMediaFiles: FileEntry[];
	audioEntries?: FileEntry[];
	trackMetaMap?: Record<string, TrackMetadata>;
	currentTrackId?: string | null;
	onAddWallpaperFile: (file: File, options?: { folderId?: string | null; skipToast?: boolean }) => Promise<void> | void;
	onUpdateConfig: (next: WallpaperConfig) => void;
	onDeleteWallpaper: (id: string) => Promise<void> | void;
	onCreateFolder?: (name: string) => WallpaperFolder | null;
	onRenameFolder?: (folderId: string, newName: string) => void;
	onDeleteFolder?: (folderId: string) => void;
	onSetFolderWallpapers?: (folderId: string, wallpaperIds: string[]) => void;
	onToggleWallpaperInFolder?: (folderId: string, wallpaperId: string) => void;
	onRotateNow?: (override?: { folderId?: string | null; ruleId?: string; order?: "sequential" | "shuffle" }) => void;
}) => {
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const [draggingOver, setDraggingOver] = useState(false);
	const [selectedFolderId, setSelectedFolderId] = useState<string>("all");
	const [newFolderName, setNewFolderName] = useState("");
	const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
	const [editingFolderName, setEditingFolderName] = useState("");
	const [manageFolderId, setManageFolderId] = useState<string | null>(null);
	const [assignWallpaperId, setAssignWallpaperId] = useState<string | null>(null);

	// Global rotation custom input state
	const initialGlobalSplit = splitMinutesToUnit(config.rotationIntervalMinutes ?? 1);
	const [globalCustomVal, setGlobalCustomVal] = useState<number>(initialGlobalSplit.value);
	const [globalCustomUnit, setGlobalCustomUnit] = useState<IntervalUnit>(initialGlobalSplit.unit);

	// Playlist-linked rotation builder state
	const [rulePlaylistId, setRulePlaylistId] = useState<string>(() => playlists[0]?.id || "");
	const [ruleFolderId, setRuleFolderId] = useState<string>(() => wallpaperFolders[0]?.id || "all");
	const [ruleIntervalVal, setRuleIntervalVal] = useState<number>(2);
	const [ruleIntervalUnit, setRuleIntervalUnit] = useState<IntervalUnit>("hours");
	const [ruleOrder, setRuleOrder] = useState<"sequential" | "shuffle">("sequential");
	const [nowMs, setNowMs] = useState(() => Date.now());

	useEffect(() => {
		const split = splitMinutesToUnit(config.rotationIntervalMinutes ?? 1);
		setGlobalCustomVal(split.value);
		setGlobalCustomUnit(split.unit);
	}, [config.rotationIntervalMinutes]);

	useEffect(() => {
		if (!rulePlaylistId && playlists.length > 0) setRulePlaylistId(playlists[0].id);
		else if (rulePlaylistId && !playlists.some((p) => p.id === rulePlaylistId)) setRulePlaylistId(playlists[0]?.id || "");
	}, [playlists, rulePlaylistId]);

	useEffect(() => {
		if (ruleFolderId !== "all" && !wallpaperFolders.some((f) => f.id === ruleFolderId)) {
			setRuleFolderId(wallpaperFolders[0]?.id || "all");
		}
	}, [wallpaperFolders, ruleFolderId]);

	useEffect(() => {
		if (selectedFolderId !== "all" && !wallpaperFolders.some((f) => f.id === selectedFolderId)) {
			setSelectedFolderId("all");
		}
	}, [wallpaperFolders, selectedFolderId]);

	useEffect(() => {
		const id = window.setInterval(() => setNowMs(Date.now()), 5000);
		return () => window.clearInterval(id);
	}, []);

	const wallpaperMap = useMemo(() => new Map(wallpapers.map((w) => [w.id, w])), [wallpapers]);
	const selectedFolder = useMemo(
		() => selectedFolderId === "all" ? null : wallpaperFolders.find((f) => f.id === selectedFolderId) || null,
		[selectedFolderId, wallpaperFolders]
	);
	const displayedWallpapers = useMemo(() => {
		if (!selectedFolder) return wallpapers;
		return selectedFolder.wallpaperIds.map((id) => wallpaperMap.get(id)).filter((w): w is WallpaperItem => Boolean(w));
	}, [selectedFolder, wallpaperMap, wallpapers]);

	const imageOrGifEntries = deviceMediaFiles.filter((f) => f.category === "image" || f.extension === "mp4" || f.extension === "webm");
	const songsWithArt = audioEntries.filter((e) => !trackMetaMap[e.id]?.isAudiobook && Boolean(trackMetaMap[e.id]?.coverUrl));
	const currentSongMeta = currentTrackId ? trackMetaMap[currentTrackId] : undefined;
	const activeSource = config.source || "wallpaper";

	const handleFiles = async (files: FileList | File[]) => {
		const valid = Array.from(files).filter((file) => file.type.startsWith("image/") || file.type.startsWith("video/") || /\.(gif|webp|png|jpe?g|avif|mp4|webm)$/i.test(file.name));
		const folderTarget = selectedFolderId !== "all" ? selectedFolderId : null;
		for (let i = 0; i < valid.length; i++) {
			await onAddWallpaperFile(valid[i], {
				folderId: folderTarget,
				skipToast: valid.length > 1 && i < valid.length - 1,
			});
		}
	};

	const playlistRules = config.playlistRules || [];
	const effectiveDriverPlaylistId = activePlaylistId || config.selectedPlaylistId || null;
	const activeMatchedRule = useMemo(
		() => (effectiveDriverPlaylistId ? playlistRules.find((r) => r.enabled && r.playlistId === effectiveDriverPlaylistId) || null : null),
		[effectiveDriverPlaylistId, playlistRules]
	);

	const globalMinutes = clampWallpaperIntervalMinutes(config.rotationIntervalMinutes ?? 1, 1);
	const globalNextAt = (config.rotationLastChangedAt || 0) > 0 ? (config.rotationLastChangedAt || 0) + globalMinutes * 60_000 : 0;
	const ruleMinutes = combineUnitToMinutes(ruleIntervalVal, ruleIntervalUnit);

	const handleSavePlaylistRule = (activateImmediately: boolean) => {
		if (!rulePlaylistId) return;
		const existing = playlistRules.find((r) => r.playlistId === rulePlaylistId);
		const now = Date.now();
		const ruleId = existing?.id || `wpr:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
		const nextRule: PlaylistWallpaperRule = {
			id: ruleId,
			playlistId: rulePlaylistId,
			folderId: ruleFolderId || "all",
			intervalMinutes: ruleMinutes,
			order: ruleOrder,
			enabled: true,
			lastRotatedAt: now,
		};
		const nextRules = existing
			? playlistRules.map((r) => (r.id === existing.id ? nextRule : r))
			: [nextRule, ...playlistRules];

		let nextActiveWpId = config.activeWallpaperId;
		if (activateImmediately) {
			const pool = ruleFolderId === "all"
				? wallpapers
				: (wallpaperFolders.find((f) => f.id === ruleFolderId)?.wallpaperIds || [])
						.map((id) => wallpaperMap.get(id))
						.filter((w): w is WallpaperItem => Boolean(w));
			if (pool.length > 0 && (!nextActiveWpId || !pool.some((w) => w.id === nextActiveWpId))) {
				nextActiveWpId = ruleOrder === "shuffle" ? pool[Math.floor(Math.random() * pool.length)].id : pool[0].id;
			}
		}

		onUpdateConfig({
			...config,
			playlistRules: nextRules,
			...(activateImmediately
				? {
						source: "wallpaper",
						scope: config.scope === "off" ? "global" : config.scope,
						selectedPlaylistId: rulePlaylistId,
						activeFolderId: ruleFolderId === "all" ? null : ruleFolderId,
						activeWallpaperId: nextActiveWpId,
						rotationLastChangedAt: now,
					}
				: {}),
		});
	};

	const manageFolder = manageFolderId ? wallpaperFolders.find((f) => f.id === manageFolderId) || null : null;
	const assignWallpaper = assignWallpaperId ? wallpaperMap.get(assignWallpaperId) || null : null;

	return (
		<div className="steady-scroll h-full overflow-y-auto px-4 pb-28 pt-4 sm:px-6">
			<div className="mx-auto max-w-5xl space-y-6">
				<div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
					<div>
						<h1 className="font-display text-2xl font-semibold tracking-tight text-white">4K Wallpapers & Animated GIFs</h1>
						<p className="mt-1 text-sm text-zinc-400">
							Organize wallpapers into playlist-style folders, rotate every 1 minute to 30 days, or link folders to playlists.
						</p>
					</div>
					<button
						type="button"
						onClick={() => fileInputRef.current?.click()}
						className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-violet-500"
					>
						<ImagePlus className="h-4 w-4" />
						<span>{selectedFolder ? `Add to "${selectedFolder.name}"` : "Add 4K Wallpaper / GIF"}</span>
					</button>
					<input
						ref={fileInputRef}
						type="file"
						multiple
						accept="image/gif,image/png,image/jpeg,image/webp,image/avif,video/mp4,video/webm"
						className="hidden"
						onChange={(e) => {
							if (e.target.files) handleFiles(e.target.files);
							e.target.value = "";
						}}
					/>
				</div>

				{/* Upload dropzone */}
				<div
					onDragOver={(e) => {
						e.preventDefault();
						setDraggingOver(true);
					}}
					onDragLeave={() => setDraggingOver(false)}
					onDrop={(e) => {
						e.preventDefault();
						setDraggingOver(false);
						if (e.dataTransfer.files) handleFiles(e.dataTransfer.files);
					}}
					onClick={() => fileInputRef.current?.click()}
					role="button"
					tabIndex={0}
					onKeyDown={(e) => {
						if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
					}}
					className={`flex min-h-[110px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed p-5 text-center backdrop-blur-sm transition-colors ${
						draggingOver ? "border-violet-400 bg-violet-500/15" : "border-zinc-700/80 bg-black/45 hover:border-zinc-600 hover:bg-black/55"
					}`}
				>
					<Upload className="h-6 w-6 text-violet-400" />
					<p className="mt-2 text-sm font-medium text-zinc-100">
						{selectedFolder
							? `Tap or drop wallpapers directly into "${selectedFolder.name}"`
							: "Tap or drop 4K GIF, PNG, JPG, WebP, or MP4 wallpapers"}
					</p>
					<p className="mt-1 text-xs text-zinc-400">Stored locally on your device · Zero compression on animated GIFs</p>
				</div>

				{/* Wallpaper Folders (Playlist-style Storage) */}
				<div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-black/50 p-5 backdrop-blur-md">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div>
							<div className="flex items-center gap-2">
								<Folder className="h-4 w-4 text-violet-400" />
								<h2 className="font-display text-base font-semibold text-zinc-100">Wallpaper Folders (Playlists)</h2>
							</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								Store collections of wallpapers in folders like playlists for one-tap switching and timed rotation.
							</p>
						</div>
						{onCreateFolder && (
							<form
								onSubmit={(e) => {
									e.preventDefault();
									const created = onCreateFolder(newFolderName);
									if (created) {
										setNewFolderName("");
										setSelectedFolderId(created.id);
										onUpdateConfig({ ...config, activeFolderId: created.id });
									}
								}}
								className="flex w-full items-center gap-2 sm:w-auto"
							>
								<input
									type="text"
									value={newFolderName}
									onChange={(e) => setNewFolderName(e.target.value)}
									placeholder="New folder name..."
									className="min-h-[40px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none sm:w-48"
								/>
								<button
									type="submit"
									disabled={!newFolderName.trim()}
									className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
								>
									<FolderPlus className="h-3.5 w-3.5" />
									<span>Create Folder</span>
								</button>
							</form>
						)}
					</div>

					<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
						{/* All Wallpapers virtual folder */}
						<button
							type="button"
							onClick={() => {
								setSelectedFolderId("all");
								onUpdateConfig({ ...config, activeFolderId: null });
							}}
							className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
								selectedFolderId === "all"
									? "border-violet-400 bg-violet-600/20"
									: "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
							}`}
						>
							<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-violet-300">
								<Layers className="h-5 w-5" />
							</div>
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-semibold text-white">All Wallpapers</p>
								<p className="font-mono text-[11px] text-zinc-400">
									{wallpapers.length} {wallpapers.length === 1 ? "item" : "items"}
								</p>
							</div>
							{selectedFolderId === "all" && <Check className="h-4 w-4 shrink-0 text-violet-300" />}
						</button>

						{wallpaperFolders.map((folder) => {
							const validCount = folder.wallpaperIds.filter((id) => wallpaperMap.has(id)).length;
							const isSelected = selectedFolderId === folder.id;
							const isEditing = editingFolderId === folder.id;
							return (
								<div
									key={folder.id}
									className={`flex items-center gap-2.5 rounded-xl border p-3 transition-colors ${
										isSelected
											? "border-violet-400 bg-violet-600/20"
											: "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
									}`}
								>
									<button
										type="button"
										onClick={() => {
											setSelectedFolderId(folder.id);
											onUpdateConfig({ ...config, activeFolderId: folder.id });
										}}
										className="flex min-w-0 flex-1 items-center gap-3 text-left"
									>
										<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-amber-300">
											<Folder className="h-5 w-5" />
										</div>
										<div className="min-w-0 flex-1">
											{isEditing ? (
												<input
													type="text"
													value={editingFolderName}
													autoFocus
													onClick={(e) => e.stopPropagation()}
													onChange={(e) => setEditingFolderName(e.target.value)}
													onKeyDown={(e) => {
														if (e.key === "Enter") {
															e.preventDefault();
															onRenameFolder?.(folder.id, editingFolderName);
															setEditingFolderId(null);
														} else if (e.key === "Escape") {
															setEditingFolderId(null);
														}
													}}
													onBlur={() => {
														if (editingFolderName.trim()) onRenameFolder?.(folder.id, editingFolderName);
														setEditingFolderId(null);
													}}
													className="w-full rounded-md border border-violet-400 bg-zinc-900 px-2 py-0.5 text-xs text-white focus:outline-none"
												/>
											) : (
												<p className="truncate text-sm font-semibold text-white">{folder.name}</p>
											)}
											<p className="font-mono text-[11px] text-zinc-400">
												{validCount} {validCount === 1 ? "wallpaper" : "wallpapers"}
											</p>
										</div>
									</button>
									<div className="flex shrink-0 items-center gap-1">
										{onSetFolderWallpapers && (
											<button
												type="button"
												onClick={() => setManageFolderId(folder.id)}
												title="Pick wallpapers for folder"
												aria-label={`Pick wallpapers for ${folder.name}`}
												className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-violet-400 hover:text-white"
											>
												<Plus className="h-3.5 w-3.5" />
											</button>
										)}
										{onRenameFolder && (
											<button
												type="button"
												onClick={() => {
													setEditingFolderId(folder.id);
													setEditingFolderName(folder.name);
												}}
												title="Rename folder"
												aria-label={`Rename ${folder.name}`}
												className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-900 hover:text-white"
											>
												<Pencil className="h-3.5 w-3.5" />
											</button>
										)}
										{onDeleteFolder && (
											<button
												type="button"
												onClick={() => onDeleteFolder(folder.id)}
												title="Delete folder"
												aria-label={`Delete folder ${folder.name}`}
												className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
											>
												<Trash2 className="h-3.5 w-3.5" />
											</button>
										)}
									</div>
								</div>
							);
						})}
					</div>
				</div>

				{/* Timed Auto-Change Wallpaper (1 minute to 30 days) */}
				<div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-black/50 p-5 backdrop-blur-md">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div>
							<div className="flex items-center gap-2">
								<Clock className="h-4 w-4 text-violet-400" />
								<h2 className="font-display text-base font-semibold text-zinc-100">Auto-Change Wallpaper Timer</h2>
							</div>
							<p className="mt-0.5 text-xs text-zinc-400">
								Automatically cycle backgrounds every 1 minute up to 30 days ({MAX_WALLPAPER_ROTATION_MINUTES.toLocaleString()} minutes max).
							</p>
						</div>
						<div className="flex items-center gap-2">
							{onRotateNow && wallpapers.length > 0 && (
								<button
									type="button"
									onClick={() => onRotateNow({ folderId: config.activeFolderId })}
									className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
								>
									<SkipForward className="h-3.5 w-3.5 text-violet-300" />
									<span>Next Now</span>
								</button>
							)}
							<button
								type="button"
								onClick={() => {
									const nextEnabled = !config.rotationEnabled;
									onUpdateConfig({
										...config,
										rotationEnabled: nextEnabled,
										source: nextEnabled ? "wallpaper" : config.source,
										scope: nextEnabled && config.scope === "off" ? "global" : config.scope,
										rotationLastChangedAt: nextEnabled ? Date.now() : config.rotationLastChangedAt,
									});
								}}
								className={`flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
									config.rotationEnabled
										? "border-violet-400 bg-violet-600 text-white"
										: "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
								}`}
							>
								<RefreshCw className={`h-3.5 w-3.5 ${config.rotationEnabled ? "animate-spin" : ""}`} style={{ animationDuration: "6s" }} />
								<span>{config.rotationEnabled ? "Auto-Change On" : "Auto-Change Off"}</span>
							</button>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
						<div className="space-y-3">
							<label className="block space-y-1.5">
								<span className="text-xs font-medium text-zinc-300">Rotate From Folder</span>
								<select
									value={config.activeFolderId || "all"}
									onChange={(e) => {
										const nextFolder = e.target.value === "all" ? null : e.target.value;
										setSelectedFolderId(e.target.value);
										onUpdateConfig({
											...config,
											activeFolderId: nextFolder,
											rotationLastChangedAt: Date.now(),
										});
									}}
									className="min-h-[42px] w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
								>
									<option value="all">All Wallpapers ({wallpapers.length})</option>
									{wallpaperFolders.map((f) => (
										<option key={f.id} value={f.id}>
											{f.name} ({f.wallpaperIds.filter((id) => wallpaperMap.has(id)).length})
										</option>
									))}
								</select>
							</label>

							<div className="space-y-1.5">
								<span className="text-xs font-medium text-zinc-300">Rotation Order</span>
								<div className="grid grid-cols-2 gap-2">
									{(["sequential", "shuffle"] as const).map((ord) => (
										<button
											key={ord}
											type="button"
											onClick={() => onUpdateConfig({ ...config, rotationOrder: ord })}
											className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-medium capitalize transition-colors ${
												(config.rotationOrder || "sequential") === ord
													? "border-violet-400 bg-violet-600/25 text-white"
													: "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
											}`}
										>
											{ord === "shuffle" ? <Shuffle className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
											<span>{ord}</span>
										</button>
									))}
								</div>
							</div>
						</div>

						<div className="space-y-3">
							<div className="space-y-1.5">
								<div className="flex items-center justify-between text-xs">
									<span className="font-medium text-zinc-300">Quick Intervals (1m – 30d)</span>
									<span className="font-mono text-violet-300">Every {formatIntervalLabel(globalMinutes)}</span>
								</div>
								<div className="flex flex-wrap gap-1.5">
									{GLOBAL_PRESETS.map((p) => (
										<button
											key={p.label}
											type="button"
											onClick={() =>
												onUpdateConfig({
													...config,
													rotationIntervalMinutes: p.minutes,
													rotationLastChangedAt: Date.now(),
												})
											}
											className={`min-h-[32px] rounded-lg border px-2.5 font-mono text-[11px] font-medium transition-colors ${
												globalMinutes === p.minutes
													? "border-violet-400 bg-violet-600 text-white"
													: "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
											}`}
										>
											{p.label}
										</button>
									))}
								</div>
							</div>

							<div className="space-y-1.5">
								<span className="text-xs font-medium text-zinc-300">Custom Time (1 minute to 30 days)</span>
								<div className="flex items-center gap-2">
									<input
										type="number"
										min={1}
										max={globalCustomUnit === "days" ? 30 : globalCustomUnit === "hours" ? 720 : MAX_WALLPAPER_ROTATION_MINUTES}
										value={globalCustomVal}
										onChange={(e) => {
											const raw = parseInt(e.target.value || "1", 10);
											const safe = Number.isFinite(raw) ? Math.max(1, raw) : 1;
											setGlobalCustomVal(safe);
											const mins = combineUnitToMinutes(safe, globalCustomUnit);
											onUpdateConfig({
												...config,
												rotationIntervalMinutes: mins,
												rotationLastChangedAt: Date.now(),
											});
										}}
										aria-label="Custom wallpaper interval value"
										className="min-h-[40px] w-24 rounded-xl border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-white focus:border-violet-500 focus:outline-none"
									/>
									<select
										value={globalCustomUnit}
										onChange={(e) => {
											const unit = e.target.value as IntervalUnit;
											const maxForUnit = unit === "days" ? 30 : unit === "hours" ? 720 : MAX_WALLPAPER_ROTATION_MINUTES;
											const capped = Math.min(maxForUnit, Math.max(1, globalCustomVal));
											setGlobalCustomUnit(unit);
											setGlobalCustomVal(capped);
											onUpdateConfig({
												...config,
												rotationIntervalMinutes: combineUnitToMinutes(capped, unit),
												rotationLastChangedAt: Date.now(),
											});
										}}
										aria-label="Custom wallpaper interval unit"
										className="min-h-[40px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
									>
										<option value="minutes">Minutes (min 1m)</option>
										<option value="hours">Hours</option>
										<option value="days">Days (max 30d)</option>
									</select>
								</div>
							</div>
						</div>
					</div>

					{config.rotationEnabled && !activeMatchedRule && (
						<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3.5 py-2.5 text-xs text-violet-100">
							<span>
								Rotating every <strong>{formatIntervalLabel(globalMinutes)}</strong> from{" "}
								<strong>
									{config.activeFolderId
										? wallpaperFolders.find((f) => f.id === config.activeFolderId)?.name || "Folder"
										: "All Wallpapers"}
								</strong>
							</span>
							{globalNextAt > 0 && (
								<span className="font-mono text-[11px] text-violet-200">
									Next change in {formatCountdown(globalNextAt, nowMs)}
								</span>
							)}
						</div>
					)}
				</div>

				{/* Pick a Playlist -> Auto-change Background from Folder every X Hours */}
				<div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-black/50 p-5 backdrop-blur-md">
					<div>
						<div className="flex items-center gap-2">
							<ListMusic className="h-4 w-4 text-amber-300" />
							<h2 className="font-display text-base font-semibold text-zinc-100">Playlist Background Automation</h2>
						</div>
						<p className="mt-0.5 text-xs text-zinc-400">
							Pick any music or audiobook playlist and automatically rotate the wallpaper from a wallpaper folder every set number of hours (or custom time).
						</p>
					</div>

					{playlists.length === 0 ? (
						<div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 text-xs text-zinc-400">
							Create a playlist in Fang of Justice first, then come back here to pair it with a wallpaper folder.
						</div>
					) : (
						<div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4">
							<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
								<label className="space-y-1.5">
									<span className="text-xs font-medium text-zinc-300">1. Pick Playlist</span>
									<select
										value={rulePlaylistId}
										onChange={(e) => setRulePlaylistId(e.target.value)}
										className="min-h-[42px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
									>
										{playlists.map((pl) => (
											<option key={pl.id} value={pl.id}>
												{pl.name} {pl.isAudiobookPlaylist ? "(Audiobook)" : ""} · {pl.trackIds.length} tracks
											</option>
										))}
									</select>
								</label>

								<label className="space-y-1.5">
									<span className="text-xs font-medium text-zinc-300">2. Wallpaper Folder</span>
									<select
										value={ruleFolderId}
										onChange={(e) => setRuleFolderId(e.target.value)}
										className="min-h-[42px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
									>
										<option value="all">All Wallpapers ({wallpapers.length})</option>
										{wallpaperFolders.map((f) => (
											<option key={f.id} value={f.id}>
												{f.name} ({f.wallpaperIds.filter((id) => wallpaperMap.has(id)).length})
											</option>
										))}
									</select>
								</label>
							</div>

							<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
								<div className="space-y-1.5">
									<span className="text-xs font-medium text-zinc-300">3. Change Wallpaper Every</span>
									<div className="flex flex-wrap gap-1.5">
										{PLAYLIST_HOUR_PRESETS.map((p) => (
											<button
												key={p.label}
												type="button"
												onClick={() => {
													const split = splitMinutesToUnit(p.minutes);
													setRuleIntervalVal(split.value);
													setRuleIntervalUnit(split.unit);
												}}
												className={`min-h-[30px] rounded-lg border px-2 font-mono text-[11px] transition-colors ${
													ruleMinutes === p.minutes
														? "border-amber-400 bg-amber-500/25 text-amber-200"
														: "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"
												}`}
											>
												{p.label}
											</button>
										))}
									</div>
									<div className="flex items-center gap-2 pt-1">
										<input
											type="number"
											min={1}
											max={ruleIntervalUnit === "days" ? 30 : ruleIntervalUnit === "hours" ? 720 : MAX_WALLPAPER_ROTATION_MINUTES}
											value={ruleIntervalVal}
											onChange={(e) => {
												const raw = parseInt(e.target.value || "1", 10);
												setRuleIntervalVal(Number.isFinite(raw) ? Math.max(1, raw) : 1);
											}}
											aria-label="Playlist wallpaper interval value"
											className="min-h-[38px] w-24 rounded-xl border border-zinc-800 bg-zinc-900 px-3 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
										/>
										<select
											value={ruleIntervalUnit}
											onChange={(e) => {
												const nextUnit = e.target.value as IntervalUnit;
												const maxVal = nextUnit === "days" ? 30 : nextUnit === "hours" ? 720 : MAX_WALLPAPER_ROTATION_MINUTES;
												setRuleIntervalUnit(nextUnit);
												setRuleIntervalVal((v) => Math.min(maxVal, Math.max(1, v)));
											}}
											aria-label="Playlist wallpaper interval unit"
											className="min-h-[38px] flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
										>
											<option value="hours">Hours</option>
											<option value="minutes">Minutes (min 1m)</option>
											<option value="days">Days (max 30d)</option>
										</select>
									</div>
								</div>

								<div className="flex flex-col justify-between gap-2">
									<div className="space-y-1.5">
										<span className="text-xs font-medium text-zinc-300">4. Order & Save</span>
										<div className="grid grid-cols-2 gap-2">
											{(["sequential", "shuffle"] as const).map((ord) => (
												<button
													key={ord}
													type="button"
													onClick={() => setRuleOrder(ord)}
													className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border text-xs font-medium capitalize transition-colors ${
														ruleOrder === ord
															? "border-amber-400 bg-amber-500/20 text-amber-100"
															: "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
													}`}
												>
													{ord === "shuffle" ? <Shuffle className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
													<span>{ord}</span>
												</button>
											))}
										</div>
									</div>

									<div className="flex flex-wrap gap-2">
										<button
											type="button"
											onClick={() => handleSavePlaylistRule(true)}
											className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
										>
											<Check className="h-3.5 w-3.5" />
											<span>Save & Activate Now</span>
										</button>
										<button
											type="button"
											onClick={() => handleSavePlaylistRule(false)}
											className="flex min-h-[40px] items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
										>
											Save Auto-On-Play
										</button>
									</div>
								</div>
							</div>
						</div>
					)}

					{playlistRules.length > 0 && (
						<div className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950/60">
							{playlistRules.map((rule) => {
								const pl = playlists.find((p) => p.id === rule.playlistId);
								const folder = rule.folderId === "all" ? null : wallpaperFolders.find((f) => f.id === rule.folderId);
								const folderLabel = rule.folderId === "all" ? "All Wallpapers" : folder?.name || "Deleted Folder";
								const isActiveRule = Boolean(activeMatchedRule && activeMatchedRule.id === rule.id);
								const isManuallySelected = config.selectedPlaylistId === rule.playlistId;
								const ruleNextAt = (rule.lastRotatedAt || 0) > 0 ? (rule.lastRotatedAt || 0) + rule.intervalMinutes * 60_000 : 0;
								return (
									<div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-center gap-2">
												<span className="truncate text-sm font-semibold text-white">{pl?.name || "Unknown Playlist"}</span>
												<span className="text-xs text-zinc-500">→</span>
												<span className="truncate text-xs font-medium text-amber-300">{folderLabel}</span>
												{isActiveRule && (
													<span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-emerald-300">
														Active
													</span>
												)}
											</div>
											<p className="mt-0.5 font-mono text-[11px] text-zinc-400">
												Every {formatIntervalLabel(rule.intervalMinutes)} · {rule.order}
												{isActiveRule && ruleNextAt > 0 ? ` · Next in ${formatCountdown(ruleNextAt, nowMs)}` : ""}
											</p>
										</div>
										<div className="flex flex-wrap items-center gap-1.5">
											<button
												type="button"
												onClick={() => {
													const nextSel = isManuallySelected ? null : rule.playlistId;
													onUpdateConfig({
														...config,
														selectedPlaylistId: nextSel,
														source: nextSel ? "wallpaper" : config.source,
														scope: nextSel && config.scope === "off" ? "global" : config.scope,
														activeFolderId: nextSel ? (rule.folderId === "all" ? null : rule.folderId) : config.activeFolderId,
													});
												}}
												className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
													isManuallySelected
														? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
														: "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
												}`}
											>
												{isManuallySelected ? "Pinned Active" : "Use Now"}
											</button>
											{onRotateNow && (
												<button
													type="button"
													onClick={() => onRotateNow({ ruleId: rule.id, folderId: rule.folderId, order: rule.order })}
													title="Next wallpaper in this playlist rule"
													className="flex min-h-[34px] items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
												>
													<SkipForward className="h-3 w-3" />
													<span>Next</span>
												</button>
											)}
											<button
												type="button"
												onClick={() =>
													onUpdateConfig({
														...config,
														playlistRules: playlistRules.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)),
													})
												}
												className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-medium ${
													rule.enabled
														? "border-violet-400/60 bg-violet-600/25 text-violet-200"
														: "border-zinc-800 bg-zinc-900 text-zinc-400"
												}`}
											>
												{rule.enabled ? "Enabled" : "Paused"}
											</button>
											<button
												type="button"
												onClick={() =>
													onUpdateConfig({
														...config,
														selectedPlaylistId: config.selectedPlaylistId === rule.playlistId ? null : config.selectedPlaylistId,
														playlistRules: playlistRules.filter((r) => r.id !== rule.id),
													})
												}
												aria-label="Remove playlist rule"
												className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
											>
												<Trash2 className="h-3.5 w-3.5" />
											</button>
										</div>
									</div>
								);
							})}
						</div>
					)}
				</div>

				{/* Display Scope & Visual Controls */}
				<div className="grid grid-cols-1 gap-6 rounded-2xl border border-zinc-800/80 bg-black/50 p-5 backdrop-blur-md lg:grid-cols-2">
					<div className="space-y-4">
						<div className="flex items-center gap-2 text-sm font-medium text-zinc-200">
							<Layers className="h-4 w-4 text-violet-400" />
							<span>Display Scope</span>
						</div>
						<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
							{(
								[
									{ id: "global", label: "Everywhere" },
									{ id: "audio", label: "Fang of Justice" },
									{ id: "pdf", label: "PDF Hub" },
									{ id: "off", label: "Off" },
								] as const
							).map((s) => (
								<button
									key={s.id}
									type="button"
									onClick={() =>
										onUpdateConfig({
											...config,
											scope: s.id,
										})
									}
									className={`min-h-[44px] whitespace-nowrap rounded-xl px-3 text-xs font-medium transition-colors ${
										config.scope === s.id ? "bg-violet-600 text-white" : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
									}`}
								>
									{s.label}
								</button>
							))}
						</div>
						<div className="flex items-center justify-between pt-2">
							<span className="text-sm text-zinc-300">Scaling Mode</span>
							<div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
								{(["cover", "contain"] as const).map((fit) => (
									<button
										key={fit}
										type="button"
										onClick={() =>
											onUpdateConfig({
												...config,
												fit,
											})
										}
										className={`min-h-[36px] rounded-lg px-3 text-xs font-medium capitalize transition-colors ${
											config.fit === fit ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
										}`}
									>
										{fit}
									</button>
								))}
							</div>
						</div>
					</div>
					<div className="space-y-4">
						<div>
							<div className="flex items-center justify-between text-xs text-zinc-300">
								<span>Background Dimming (Legibility Scrim)</span>
								<span className="font-mono text-zinc-400">{config.dimOpacity}%</span>
							</div>
							<SteadyScrubber
								value={config.dimOpacity}
								min={0}
								max={85}
								step={1}
								ariaLabel="Wallpaper dimming opacity"
								onChange={(val) =>
									onUpdateConfig({
										...config,
										dimOpacity: Math.round(val),
									})
								}
							/>
						</div>
						<div>
							<div className="flex items-center justify-between text-xs text-zinc-300">
								<span>Backdrop Blur</span>
								<span className="font-mono text-zinc-400">{config.blurPx} px</span>
							</div>
							<SteadyScrubber
								value={config.blurPx}
								min={0}
								max={24}
								step={1}
								ariaLabel="Wallpaper blur amount"
								onChange={(val) =>
									onUpdateConfig({
										...config,
										blurPx: Math.round(val),
									})
								}
							/>
						</div>
					</div>
				</div>

				{/* Song in Background */}
				<div className="space-y-3 rounded-2xl border border-zinc-800/80 bg-black/50 p-5 backdrop-blur-md">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div>
							<h2 className="font-display text-base font-semibold text-zinc-100">Song in Background</h2>
							<p className="mt-0.5 text-xs text-zinc-400">
								Put any song's cover art—or automatically follow the playing song—behind the player with custom dim, blur & fit above.
							</p>
						</div>
						<button
							type="button"
							onClick={() =>
								onUpdateConfig({
									...config,
									source: activeSource === "current-song" ? "wallpaper" : "current-song",
									scope: activeSource === "current-song" ? config.scope : config.scope === "off" ? "global" : config.scope,
								})
							}
							className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
								activeSource === "current-song" && config.scope !== "off"
									? "border-violet-400 bg-violet-600 text-white"
									: "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
							}`}
						>
							<Disc3 className="h-4 w-4" />
							<span>{activeSource === "current-song" && config.scope !== "off" ? "Following Playing Song" : "Follow Playing Song"}</span>
						</button>
					</div>
					{activeSource === "current-song" && currentSongMeta && (
						<div className="flex items-center gap-3 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3 py-2">
							<div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900">
								{currentSongMeta.coverUrl ? (
									<img src={currentSongMeta.coverUrl} alt={currentSongMeta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
								) : (
									<Music className="h-4 w-4 text-zinc-400" />
								)}
							</div>
							<div className="min-w-0 flex-1">
								<p className="truncate text-xs font-semibold text-white">{currentSongMeta.title}</p>
								<p className="truncate text-[11px] text-zinc-300">
									{currentSongMeta.coverUrl ? "Active as live background" : "No cover art on current song — using fallback"}
								</p>
							</div>
						</div>
					)}
					{songsWithArt.length > 0 && (
						<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
							{songsWithArt.slice(0, 20).map((entry) => {
								const meta = trackMetaMap[entry.id];
								const isPinned = activeSource === "pinned-song" && config.songTrackId === entry.id && config.scope !== "off";
								return (
									<button
										key={entry.id}
										type="button"
										onClick={() =>
											onUpdateConfig({
												...config,
												source: "pinned-song",
												songTrackId: entry.id,
												scope: config.scope === "off" ? "global" : config.scope,
											})
										}
										className={`group relative aspect-square overflow-hidden rounded-xl border text-left transition-colors ${
											isPinned ? "border-violet-400 ring-1 ring-violet-400/50" : "border-zinc-800 bg-zinc-900 hover:border-violet-500/60"
										}`}
									>
										{meta?.coverUrl && <img src={meta.coverUrl} alt={meta.title} referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
										<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent p-2 pt-6">
											<p className="truncate text-[11px] font-medium text-white">{meta?.title || entry.name}</p>
											<p className="truncate text-[10px] text-zinc-300">{meta?.artist || ""}</p>
										</div>
										{isPinned && (
											<span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-md bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
												<Check className="h-3 w-3" />
												<span>Active</span>
											</span>
										)}
									</button>
								);
							})}
						</div>
					)}
				</div>

				{/* Saved Wallpapers Grid (Filtered by Selected Folder) */}
				<div className="space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="font-display text-base font-semibold text-zinc-100">
							{selectedFolder ? `${selectedFolder.name} (${displayedWallpapers.length})` : `Your Saved Wallpapers (${wallpapers.length})`}
						</h2>
						{selectedFolder && onSetFolderWallpapers && (
							<button
								type="button"
								onClick={() => setManageFolderId(selectedFolder.id)}
								className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
							>
								<Plus className="h-3.5 w-3.5 text-violet-300" />
								<span>Pick Wallpapers for Folder</span>
							</button>
						)}
					</div>

					{displayedWallpapers.length === 0 ? (
						<div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-8 text-center">
							<p className="text-sm text-zinc-400">
								{selectedFolder
									? `No wallpapers in "${selectedFolder.name}" yet. Upload files above or pick from your saved wallpapers.`
									: "No wallpapers saved yet. Add a 4K GIF or photo above, or tap any image in your device storage below."}
							</p>
						</div>
					) : (
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
							{displayedWallpapers.map((wp) => {
								const memberFolderCount = wallpaperFolders.filter((f) => f.wallpaperIds.includes(wp.id)).length;
								return (
									<WallpaperCard
										key={wp.id}
										item={wp}
										isActive={activeSource === "wallpaper" && config.activeWallpaperId === wp.id}
										folderCount={memberFolderCount}
										inSelectedFolder={Boolean(selectedFolder)}
										onActivate={() =>
											onUpdateConfig({
												...config,
												source: "wallpaper",
												activeWallpaperId: wp.id,
												activeFolderId: selectedFolder ? selectedFolder.id : config.activeFolderId,
												scope: config.scope === "off" ? "global" : config.scope,
												rotationLastChangedAt: Date.now(),
											})
										}
										onManageFolders={wallpaperFolders.length > 0 ? () => setAssignWallpaperId(wp.id) : undefined}
										onRemoveFromFolder={
											selectedFolder && onToggleWallpaperInFolder
												? () => onToggleWallpaperInFolder(selectedFolder.id, wp.id)
												: undefined
										}
										onDelete={() => void onDeleteWallpaper(wp.id)}
									/>
								);
							})}
						</div>
					)}
				</div>

				{imageOrGifEntries.length > 0 && (
					<div className="space-y-3">
						<h2 className="font-display text-base font-semibold text-zinc-100">
							From Connected Device Storage ({imageOrGifEntries.length})
						</h2>
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
							{imageOrGifEntries.slice(0, 25).map((entry) => (
								<DeviceWallpaperQuickCard
									key={entry.id}
									entry={entry}
									onUse={async () => {
										const file = await resolveEntryFile(entry);
										if (file) {
											await onAddWallpaperFile(file, {
												folderId: selectedFolderId !== "all" ? selectedFolderId : null,
											});
										}
									}}
								/>
							))}
						</div>
					</div>
				)}
			</div>

			{/* Modal: Pick multiple saved wallpapers into a folder */}
			{manageFolder && onSetFolderWallpapers && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
					<div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
						<div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
							<div>
								<h3 className="font-display text-base font-semibold text-white">Add Wallpapers to "{manageFolder.name}"</h3>
								<p className="text-xs text-zinc-400">Tap wallpapers to include or remove them from this folder.</p>
							</div>
							<button
								type="button"
								onClick={() => setManageFolderId(null)}
								aria-label="Close modal"
								className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-white"
							>
								<X className="h-4 w-4" />
							</button>
						</div>
						<div className="steady-scroll flex-1 overflow-y-auto p-4">
							{wallpapers.length === 0 ? (
								<p className="py-8 text-center text-xs text-zinc-400">No saved wallpapers yet. Upload some first.</p>
							) : (
								<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
									{wallpapers.map((wp) => {
										const checked = manageFolder.wallpaperIds.includes(wp.id);
										return (
											<FolderPickWallpaperTile
												key={wp.id}
												item={wp}
												checked={checked}
												onToggle={() => {
													const nextIds = checked
														? manageFolder.wallpaperIds.filter((id) => id !== wp.id)
														: [wp.id, ...manageFolder.wallpaperIds];
													onSetFolderWallpapers(manageFolder.id, nextIds);
												}}
											/>
										);
									})}
								</div>
							)}
						</div>
						<div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3">
							<span className="font-mono text-xs text-zinc-400">
								{manageFolder.wallpaperIds.filter((id) => wallpaperMap.has(id)).length} selected
							</span>
							<button
								type="button"
								onClick={() => setManageFolderId(null)}
								className="min-h-[38px] rounded-xl bg-violet-600 px-4 text-xs font-semibold text-white hover:bg-violet-500"
							>
								Done
							</button>
						</div>
					</div>
				</div>
			)}

			{/* Modal: Assign one wallpaper to multiple folders */}
			{assignWallpaper && onToggleWallpaperInFolder && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
					<div className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
						<div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
							<div className="min-w-0">
								<h3 className="truncate font-display text-base font-semibold text-white">Assign to Wallpaper Folders</h3>
								<p className="truncate text-xs text-zinc-400">{assignWallpaper.name}</p>
							</div>
							<button
								type="button"
								onClick={() => setAssignWallpaperId(null)}
								aria-label="Close modal"
								className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-white"
							>
								<X className="h-4 w-4" />
							</button>
						</div>
						<div className="divide-y divide-zinc-800/80 p-2">
							{wallpaperFolders.map((f) => {
								const checked = f.wallpaperIds.includes(assignWallpaper.id);
								return (
									<button
										key={f.id}
										type="button"
										onClick={() => onToggleWallpaperInFolder(f.id, assignWallpaper.id)}
										className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 text-left hover:bg-zinc-900"
									>
										<div className="flex items-center gap-2.5">
											<Folder className="h-4 w-4 text-amber-300" />
											<span className="text-sm text-zinc-100">{f.name}</span>
										</div>
										<span
											className={`flex h-5 w-5 items-center justify-center rounded-md border ${
												checked ? "border-violet-400 bg-violet-600 text-white" : "border-zinc-700 bg-zinc-900"
											}`}
										>
											{checked && <Check className="h-3.5 w-3.5" />}
										</span>
									</button>
								);
							})}
						</div>
						<div className="flex justify-end border-t border-zinc-800 px-5 py-3">
							<button
								type="button"
								onClick={() => setAssignWallpaperId(null)}
								className="min-h-[36px] rounded-xl bg-violet-600 px-4 text-xs font-semibold text-white hover:bg-violet-500"
							>
								Done
							</button>
						</div>
					</div>
				</div>
			)}
		</div>
	);
};

const FolderPickWallpaperTile = ({
	item,
	checked,
	onToggle,
}: {
	item: WallpaperItem;
	checked: boolean;
	onToggle: () => void;
}) => {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		const objUrl = URL.createObjectURL(item.blob);
		setUrl(objUrl);
		return () => URL.revokeObjectURL(objUrl);
	}, [item.blob]);
	return (
		<button
			type="button"
			onClick={onToggle}
			className={`relative aspect-[9/12] overflow-hidden rounded-xl border text-left transition-colors ${
				checked ? "border-violet-400 ring-2 ring-violet-400/50" : "border-zinc-800 bg-zinc-900 opacity-75 hover:opacity-100"
			}`}
		>
			{url &&
				(item.isVideo ? (
					<video src={url} muted playsInline className="h-full w-full object-cover" />
				) : (
					<img src={url} alt={item.name} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
				))}
			<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2">
				<p className="truncate text-[11px] font-medium text-white">{item.name}</p>
			</div>
			<span
				className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border ${
					checked ? "border-violet-400 bg-violet-600 text-white" : "border-white/40 bg-black/60 text-transparent"
				}`}
			>
				<Check className="h-3.5 w-3.5" />
			</span>
		</button>
	);
};

export const WallpaperCard = ({
	item,
	isActive,
	folderCount = 0,
	inSelectedFolder = false,
	onActivate,
	onManageFolders,
	onRemoveFromFolder,
	onDelete,
}: {
	item: WallpaperItem;
	isActive: boolean;
	folderCount?: number;
	inSelectedFolder?: boolean;
	onActivate: () => void;
	onManageFolders?: () => void;
	onRemoveFromFolder?: () => void;
	onDelete: () => void;
}) => {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		const objUrl = URL.createObjectURL(item.blob);
		setUrl(objUrl);
		return () => URL.revokeObjectURL(objUrl);
	}, [item.blob]);
	return (
		<div
			className={`group relative overflow-hidden rounded-2xl border transition-colors ${
				isActive ? "border-violet-500 ring-1 ring-violet-500/40" : "border-zinc-800 bg-zinc-950"
			}`}
		>
			<button type="button" onClick={onActivate} className="block aspect-[9/14] w-full overflow-hidden bg-zinc-900 text-left focus:outline-none">
				{url &&
					(item.isVideo ? (
						<video src={url} autoPlay loop muted playsInline className="h-full w-full object-cover" />
					) : (
						<img src={url} alt={item.name} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
					))}
				<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 pt-10">
					<p className="truncate text-xs font-medium text-white">{item.name}</p>
					<p className="mt-0.5 font-mono text-[11px] text-zinc-300">
						{item.isGif ? "GIF" : item.isVideo ? "VIDEO" : "IMG"}
						{" · "}
						{formatBytes(item.size)}
						{item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
					</p>
				</div>
			</button>
			{isActive && (
				<span className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1 rounded-md bg-violet-600 px-2 py-1 text-[11px] font-semibold text-white shadow">
					<Check className="h-3 w-3" />
					<span>Active</span>
				</span>
			)}
			<div className="absolute right-2 top-2 flex items-center gap-1.5">
				{onManageFolders && (
					<button
						type="button"
						onClick={onManageFolders}
						aria-label={`Assign ${item.name} to folders`}
						title={folderCount > 0 ? `In ${folderCount} folder(s)` : "Add to wallpaper folder"}
						className="flex h-9 items-center gap-1 rounded-full bg-black/70 px-2.5 text-zinc-200 transition-colors hover:bg-violet-600 hover:text-white"
					>
						<FolderPlus className="h-3.5 w-3.5" />
						{folderCount > 0 && <span className="font-mono text-[10px]">{folderCount}</span>}
					</button>
				)}
				{inSelectedFolder && onRemoveFromFolder ? (
					<button
						type="button"
						onClick={onRemoveFromFolder}
						aria-label={`Remove ${item.name} from folder`}
						title="Remove from this folder"
						className="flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-zinc-300 transition-colors hover:bg-amber-600 hover:text-white"
					>
						<X className="h-4 w-4" />
					</button>
				) : (
					<button
						type="button"
						onClick={onDelete}
						aria-label={`Delete ${item.name}`}
						title="Delete wallpaper"
						className="flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-zinc-300 transition-colors hover:bg-red-600 hover:text-white"
					>
						<Trash2 className="h-4 w-4" />
					</button>
				)}
			</div>
		</div>
	);
};

export const DeviceWallpaperQuickCard = ({ entry, onUse }: { entry: FileEntry; onUse: () => void }) => {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		let active = true;
		let objUrl: string | null = null;
		resolveEntryFile(entry).then((file) => {
			if (!active || !file) return;
			objUrl = URL.createObjectURL(file);
			setUrl(objUrl);
		});
		return () => {
			active = false;
			if (objUrl) URL.revokeObjectURL(objUrl);
		};
	}, [entry]);
	return (
		<button type="button" onClick={onUse} className="group relative aspect-square overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left hover:border-violet-500">
			{url ? (
				entry.category === "video" ? (
					<div className="flex h-full w-full items-center justify-center bg-zinc-900">
						<Film className="h-6 w-6 text-zinc-500" />
					</div>
				) : (
					<img src={url} alt={entry.name} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
				)
			) : null}
			<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2">
				<p className="truncate text-[11px] font-medium text-white">{entry.name}</p>
				<p className="font-mono text-[10px] text-zinc-300">
					{entry.extension.toUpperCase()} · {formatBytes(entry.size)}
				</p>
			</div>
		</button>
	);
};
