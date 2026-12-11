import type {
	BackupCategory,
	BackupInspectResult,
	BackupRestoreMode,
	FolderPreferences,
} from "../types";
import {
	ArrowLeft,
	Check,
	Clock,
	Download,
	FileText,
	Folder,
	ListMusic,
	SlidersVertical,
	Upload,
	Wallpaper,
	X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

interface LiveStats {
	playedTracks: number;
	totalPlays: number;
	trackRecords: number;
	foldersCount: number;
	pinnedFolders: number;
	excludedFolders: number;
	lockedFolders: number;
	playlistsCount: number;
	queueCount: number;
	pdfsCount: number;
	linksCount: number;
	wallpapersCount: number;
	lastBackupAt: number;
}

interface BackupRestoreModalProps {
	open: boolean;
	initialTab?: "backup" | "restore";
	onClose: () => void;
	liveStats: LiveStats;
	folderPrefs: FolderPreferences;
	onExportBackup: (categories: BackupCategory[]) => Promise<void> | void;
	onInspectBackup: (file: File) => Promise<BackupInspectResult>;
	onConfirmRestore: (
		rawJson: string,
		categories: BackupCategory[],
		mode: BackupRestoreMode
	) => Promise<void> | void;
}

const DEFAULT_EXPORT_CATEGORIES: BackupCategory[] = [
	"settings",
	"playStats",
	"folders",
	"playlists",
	"pdfAndVoice",
];

function formatBackupTime(ts: number): string {
	if (!ts || ts <= 0) return "Never";
	try {
		return new Date(ts).toLocaleString("en-US", {
			month: "short",
			day: "numeric",
			year: "numeric",
			hour: "numeric",
			minute: "2-digit",
		});
	} catch {
		return "Unknown";
	}
}

export const BackupRestoreModal = ({
	open,
	initialTab = "backup",
	onClose,
	liveStats,
	folderPrefs,
	onExportBackup,
	onInspectBackup,
	onConfirmRestore,
}: BackupRestoreModalProps) => {
	const [tab, setTab] = useState<"backup" | "restore">(initialTab);
	const [exportCats, setExportCats] = useState<Set<BackupCategory>>(
		() => new Set(DEFAULT_EXPORT_CATEGORIES)
	);
	const [busy, setBusy] = useState(false);

	const [inspected, setInspected] = useState<BackupInspectResult | null>(null);
	const [inspectedFileName, setInspectedFileName] = useState("");
	const [inspectError, setInspectError] = useState<string | null>(null);
	const [restoreCats, setRestoreCats] = useState<Set<BackupCategory>>(new Set());
	const [restoreMode, setRestoreMode] = useState<BackupRestoreMode>("merge");

	const fileInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		if (open) {
			setTab(initialTab);
			setInspectError(null);
		}
	}, [open, initialTab]);

	const toggleExportCat = (cat: BackupCategory) => {
		setExportCats((prev) => {
			const next = new Set(prev);
			if (next.has(cat)) next.delete(cat);
			else next.add(cat);
			return next;
		});
	};

	const toggleRestoreCat = (cat: BackupCategory) => {
		if (!inspected?.availableCategories[cat]) return;
		setRestoreCats((prev) => {
			const next = new Set(prev);
			if (next.has(cat)) next.delete(cat);
			else next.add(cat);
			return next;
		});
	};

	const handleSelectAllExport = () => {
		const allCats: BackupCategory[] = [
			"settings",
			"playStats",
			"folders",
			"playlists",
			"pdfAndVoice",
			"wallpapers",
		];
		if (exportCats.size === allCats.length) {
			setExportCats(new Set());
		} else {
			setExportCats(new Set(allCats));
		}
	};

	const handlePickRestoreFile = async (file: File) => {
		setInspectError(null);
		setBusy(true);
		try {
			const result = await onInspectBackup(file);
			setInspected(result);
			setInspectedFileName(file.name);
			const available = (Object.keys(result.availableCategories) as BackupCategory[]).filter(
				(k) => result.availableCategories[k]
			);
			setRestoreCats(new Set(available));
		} catch (err) {
			setInspected(null);
			setInspectedFileName("");
			setInspectError(err instanceof Error ? err.message : "Could not read backup file");
		} finally {
			setBusy(false);
		}
	};

	const exportRows = useMemo(
		() => [
			{
				id: "playStats" as BackupCategory,
				title: "Play Times, Stats & Favorites",
				desc: `${liveStats.playedTracks} songs played · ${liveStats.totalPlays} total plays · favorites & bookmarks`,
				icon: Clock,
			},
			{
				id: "settings" as BackupCategory,
				title: "Audio, Video & App Settings",
				desc: "EQ presets, fade, decoder, screen-off sleep, ambient audio, sort & player layout",
				icon: SlidersVertical,
			},
			{
				id: "folders" as BackupCategory,
				title: "Folders & Organization",
				desc: `${liveStats.foldersCount} folders · ${folderPrefs.pinnedFolders.length} pinned · ${folderPrefs.excludedFolders.length} excluded · ${liveStats.lockedFolders} locked`,
				icon: Folder,
			},
			{
				id: "playlists" as BackupCategory,
				title: "Playlists & Playback Queue",
				desc: `${liveStats.playlistsCount} playlists · ${liveStats.queueCount} queued tracks`,
				icon: ListMusic,
			},
			{
				id: "pdfAndVoice" as BackupCategory,
				title: "PDF Reading, Links & Voice Readers",
				desc: `${liveStats.pdfsCount} PDF states · ${liveStats.linksCount} saved links · themes & voices`,
				icon: FileText,
			},
			{
				id: "wallpapers" as BackupCategory,
				title: "Saved Wallpapers & GIFs",
				desc: `${liveStats.wallpapersCount} saved wallpapers (optional, increases file size)`,
				icon: Wallpaper,
			},
		],
		[liveStats, folderPrefs]
	);

	const restoreRows = useMemo(() => {
		if (!inspected) return [];
		const c = inspected.counts;
		return [
			{
				id: "playStats" as BackupCategory,
				title: "Play Times, Stats & Favorites",
				desc: `${c.playedTracks} played songs · ${c.totalPlays} total plays · ${c.trackRecords} track records`,
				available: inspected.availableCategories.playStats,
				icon: Clock,
			},
			{
				id: "settings" as BackupCategory,
				title: "Audio, Video & App Settings",
				desc: `${c.settingsKeys} saved settings & preferences`,
				available: inspected.availableCategories.settings,
				icon: SlidersVertical,
			},
			{
				id: "folders" as BackupCategory,
				title: "Folders & Organization",
				desc: `${c.folders} folders · ${c.pinnedFolders} pinned · ${c.excludedFolders} excluded · ${c.lockedFolders} locked`,
				available: inspected.availableCategories.folders,
				icon: Folder,
			},
			{
				id: "playlists" as BackupCategory,
				title: "Playlists & Playback Queue",
				desc: `${c.playlists} playlists · ${c.queueTracks} queued tracks`,
				available: inspected.availableCategories.playlists,
				icon: ListMusic,
			},
			{
				id: "pdfAndVoice" as BackupCategory,
				title: "PDF Reading, Links & Voice Readers",
				desc: `${c.pdfStates} PDFs · ${c.savedLinks} links · ${c.voiceReaders} custom voices`,
				available: inspected.availableCategories.pdfAndVoice,
				icon: FileText,
			},
			{
				id: "wallpapers" as BackupCategory,
				title: "Saved Wallpapers & GIFs",
				desc: `${c.wallpapers} wallpapers & config`,
				available: inspected.availableCategories.wallpapers,
				icon: Wallpaper,
			},
		];
	}, [inspected]);

	if (!open) return null;

	return (
		<div
			className="fixed inset-0 z-[70] flex items-end justify-center bg-black/85 sm:items-center sm:p-4"
			role="dialog"
			aria-modal="true"
			aria-label="Backup and Restore"
			onClick={onClose}
		>
			<div
				onClick={(e) => e.stopPropagation()}
				className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-zinc-800 bg-[#0b0b0e] text-zinc-100 sm:rounded-2xl"
			>
				<header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800/90 bg-[#111115] px-3">
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={onClose}
							aria-label="Back"
							className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-200 hover:bg-zinc-800"
						>
							<ArrowLeft className="h-5 w-5" />
						</button>
						<h2 className="font-display text-lg font-semibold tracking-tight text-white">
							Backup &amp; Restore
						</h2>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
						className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
					>
						<X className="h-5 w-5" />
					</button>
				</header>

				<div className="border-b border-zinc-800/80 bg-[#0d0d11] px-5 py-3">
					<p className="text-xs text-zinc-400 tabular-nums">
						<span>Last backup: {formatBackupTime(liveStats.lastBackupAt)}</span>
						<span aria-hidden="true"> · </span>
						<span>{liveStats.totalPlays} plays</span>
						<span aria-hidden="true"> · </span>
						<span>{liveStats.foldersCount} folders</span>
						<span aria-hidden="true"> · </span>
						<span>{liveStats.playlistsCount} playlists</span>
					</p>
					<div
						role="tablist"
						aria-label="Backup mode"
						className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1"
					>
						<button
							type="button"
							role="tab"
							aria-selected={tab === "backup"}
							onClick={() => setTab("backup")}
							className={`min-h-[44px] whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors ${
								tab === "backup"
									? "bg-amber-400 text-zinc-950 font-semibold"
									: "text-zinc-300 hover:text-white"
							}`}
						>
							Create Backup
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={tab === "restore"}
							onClick={() => setTab("restore")}
							className={`min-h-[44px] whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors ${
								tab === "restore"
									? "bg-amber-400 text-zinc-950 font-semibold"
									: "text-zinc-300 hover:text-white"
							}`}
						>
							Restore Backup
						</button>
					</div>
				</div>

				<div className="steady-scroll flex-1 overflow-y-auto px-5 py-4">
					{tab === "backup" ? (
						<div className="space-y-4">
							<div className="flex items-center justify-between gap-3">
								<p className="text-xs text-zinc-400">
									Choose what to save in your Fang of Justice backup file.
								</p>
								<button
									type="button"
									onClick={handleSelectAllExport}
									className="min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-amber-300 hover:bg-zinc-900"
								>
									{exportCats.size === 6 ? "Deselect All" : "Select All"}
								</button>
							</div>

							<div className="divide-y divide-zinc-800/80 border-y border-zinc-800/80">
								{exportRows.map((row) => {
									const checked = exportCats.has(row.id);
									const Icon = row.icon;
									return (
										<button
											key={row.id}
											type="button"
											role="checkbox"
											aria-checked={checked}
											onClick={() => toggleExportCat(row.id)}
											className="flex min-h-[64px] w-full items-center gap-3.5 py-3 text-left transition-colors hover:bg-zinc-900/50"
										>
											<span
												className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
													checked
														? "border-amber-400 bg-amber-400 text-zinc-950"
														: "border-zinc-600 bg-transparent text-transparent"
												}`}
											>
												<Check className="h-3.5 w-3.5 stroke-[3]" />
											</span>
											<Icon className="h-5 w-5 shrink-0 text-zinc-400" />
											<div className="min-w-0 flex-1">
												<p className="text-sm font-medium text-white">{row.title}</p>
												<p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
													{row.desc}
												</p>
											</div>
										</button>
									);
								})}
							</div>
						</div>
					) : (
						<div className="space-y-4">
							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="min-w-0 flex-1">
									<p className="text-sm font-medium text-white">
										{inspected ? inspectedFileName : "Select a backup file (.json)"}
									</p>
									<p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
										{inspected
											? `${inspected.app} · Exported ${formatBackupTime(inspected.exportedAt)}`
											: "Inspect backup contents first before choosing what to restore."}
									</p>
								</div>
								<button
									type="button"
									onClick={() => fileInputRef.current?.click()}
									disabled={busy}
									className="flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
								>
									<Upload className="h-4 w-4 shrink-0" />
									<span>{inspected ? "Change File" : "Choose File"}</span>
								</button>
								<input
									ref={fileInputRef}
									type="file"
									accept="application/json,.json,.fojbak"
									className="hidden"
									onChange={(e) => {
										const f = e.target.files?.[0];
										if (f) {
											void handlePickRestoreFile(f);
											e.target.value = "";
										}
									}}
								/>
							</div>

							{inspectError && (
								<p className="border-t border-zinc-800 pt-3 text-xs font-medium text-rose-400">
									{inspectError}
								</p>
							)}

							{inspected && (
								<>
									<div className="space-y-2 border-t border-zinc-800/80 pt-4">
										<p className="text-xs font-medium text-zinc-300">Restore Mode</p>
										<div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
											<button
												type="button"
												onClick={() => setRestoreMode("merge")}
												className={`min-h-[44px] whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
													restoreMode === "merge"
														? "bg-zinc-800 text-white font-semibold"
														: "text-zinc-400 hover:text-zinc-200"
												}`}
											>
												Merge (Recommended)
											</button>
											<button
												type="button"
												onClick={() => setRestoreMode("replace")}
												className={`min-h-[44px] whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
													restoreMode === "replace"
														? "bg-zinc-800 text-white font-semibold"
														: "text-zinc-400 hover:text-zinc-200"
												}`}
											>
												Replace Selected
											</button>
										</div>
										<p className="text-xs text-zinc-400">
											{restoreMode === "merge"
												? "Keeps current stats and combines play counts, latest play timestamps, playlists, and folder rules."
												: "Overwrites checked categories with the exact contents saved in this backup."}
										</p>
									</div>

									<div className="divide-y divide-zinc-800/80 border-y border-zinc-800/80">
										{restoreRows.map((row) => {
											const checked = restoreCats.has(row.id);
											const Icon = row.icon;
											return (
												<button
													key={row.id}
													type="button"
													disabled={!row.available}
													role="checkbox"
													aria-checked={checked}
													onClick={() => toggleRestoreCat(row.id)}
													className={`flex min-h-[64px] w-full items-center gap-3.5 py-3 text-left transition-colors ${
														row.available
															? "hover:bg-zinc-900/50"
															: "cursor-not-allowed opacity-40"
													}`}
												>
													<span
														className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
															checked
																? "border-amber-400 bg-amber-400 text-zinc-950"
																: "border-zinc-600 bg-transparent text-transparent"
														}`}
													>
														<Check className="h-3.5 w-3.5 stroke-[3]" />
													</span>
													<Icon className="h-5 w-5 shrink-0 text-zinc-400" />
													<div className="min-w-0 flex-1">
														<p className="text-sm font-medium text-white">
															{row.title}
														</p>
														<p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
															{row.available ? row.desc : "Not included in this backup"}
														</p>
													</div>
												</button>
											);
										})}
									</div>
								</>
							)}
						</div>
					)}
				</div>

				<footer className="shrink-0 border-t border-zinc-800/80 bg-[#0d0d11] px-5 py-3.5">
					{tab === "backup" ? (
						<button
							type="button"
							disabled={busy || exportCats.size === 0}
							onClick={async () => {
								setBusy(true);
								try {
									await onExportBackup(Array.from(exportCats));
								} finally {
									setBusy(false);
								}
							}}
							className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-45 transition-colors"
						>
							<Download className="h-4 w-4 shrink-0" />
							<span>
								{busy
									? "Creating Backup..."
									: `Create Backup (${exportCats.size} Selected)`}
							</span>
						</button>
					) : (
						<button
							type="button"
							disabled={busy || !inspected || restoreCats.size === 0}
							onClick={async () => {
								if (!inspected) return;
								setBusy(true);
								try {
									await onConfirmRestore(
										inspected.rawJson,
										Array.from(restoreCats),
										restoreMode
									);
									onClose();
								} finally {
									setBusy(false);
								}
							}}
							className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-45 transition-colors"
						>
							<Upload className="h-4 w-4 shrink-0" />
							<span>
								{busy
									? "Restoring..."
									: inspected
									? `Restore Selected (${restoreCats.size})`
									: "Choose a Backup File First"}
							</span>
						</button>
					)}
				</footer>
			</div>
		</div>
	);
};
