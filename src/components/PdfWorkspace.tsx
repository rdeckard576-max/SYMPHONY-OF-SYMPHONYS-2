import { formatBytes } from "../lib/fileSystem";
import { PDF_THEME_PRESETS, UNIVERSE_THEME_ORDER } from "../lib/pdfEngine";
import { formatExactLeaveStamp, formatReadingMinSec } from "../lib/pdfTime";
import { compareNatural, formatShortAddedDate, loadSortState, resolvePdfYear, saveSortState, sortLibraryItems } from "../lib/sorting";
import type { FileEntry, PdfDocState, PdfThemeId, SavedLink, SortState, VoiceReaderProfile } from "../types";
import { AiVoiceReadersPanel } from "./AiVoiceReadersPanel";
import { PdfLinksPanel } from "./PdfLinksPanel";
import { PdfMetadataModal } from "./PdfMetadataModal";
import { SortControl } from "./SortControl";
import { UniverseThemeStudio } from "./UniverseThemeStudio";
import { EllipsisVertical, FileText, FolderOpen, Headphones, Link2, Lock, LockOpen, Palette, PenLine, Plus, Search, ShieldCheck, Sparkles, Star, Tag, Trash2, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";

type PdfWorkspaceTab = "recent" | "starred" | "device" | "links" | "voices";

export const PdfWorkspace = ({ pdfEntries, libraryHydrating = false, pdfStates, activeTheme, universeImages, generatingThemeId, aiError, savedLinks, voiceReaders, activeVoiceReaderId, ttsServerUrl, onSaveTtsServerUrl, onChangeTheme, onGenerateAiImage, onClearAiImage, onOpenPdf, onToggleStar, onSavePdfMetadata, onSaveLink, onDeleteLink, onSelectVoiceReader, onSaveCustomVoiceReader, onDeleteCustomVoiceReader, onImportPdfFiles, onOpenPermissions, onDeleteFile, wallpaperActive, gestureLockEnabled, lockPdfReader, isSecurityUnlocked, onOpenSecuritySettings, onLockNow, isPcLayout = false }: {
	pdfEntries: FileEntry[];
	libraryHydrating?: boolean;
	pdfStates: Record<string, PdfDocState>;
	activeTheme: PdfThemeId;
	universeImages: Partial<Record<PdfThemeId, string>>;
	generatingThemeId: PdfThemeId | null;
	aiError: string | null;
	savedLinks: SavedLink[];
	voiceReaders: VoiceReaderProfile[];
	activeVoiceReaderId: string;
	ttsServerUrl: string;
	onSaveTtsServerUrl: (url: string) => void;
	onChangeTheme: (id: PdfThemeId) => void;
	onGenerateAiImage: (id: PdfThemeId, customPrompt?: string) => Promise<void> | void;
	onClearAiImage: (id: PdfThemeId) => void;
	onOpenPdf: (entry: FileEntry) => void;
	onToggleStar: (pdfId: string) => void;
	onSavePdfMetadata: (pdfId: string, data: { author: string; year?: number; tags: string[]; summaryNotes: string }) => void;
	onSaveLink: (link: SavedLink) => void;
	onDeleteLink: (id: string) => void;
	onSelectVoiceReader: (id: string) => void;
	onSaveCustomVoiceReader: (reader: VoiceReaderProfile) => void;
	onDeleteCustomVoiceReader: (id: string) => void;
	onImportPdfFiles: (files: FileList) => void;
	onOpenPermissions: () => void;
	onDeleteFile: (entry: FileEntry) => void;
	wallpaperActive: boolean;
	gestureLockEnabled: boolean;
	lockPdfReader: boolean;
	isSecurityUnlocked: boolean;
	onOpenSecuritySettings: () => void;
	onLockNow: () => void;
	isPcLayout?: boolean;
}) => {
	const [tab, setTab] = useState<PdfWorkspaceTab>("recent");
	const [searchQuery, setSearchQuery] = useState("");
	const [selectedTag, setSelectedTag] = useState<string | null>(null);
	const [sortState, setSortState] = useState<SortState>(() => loadSortState("symphony_pdf_sort_v1", {
		field: "dateAdded",
		direction: "desc"
	}));
	const handleSortChange = (next: SortState) => {
		setSortState(next);
		saveSortState("symphony_pdf_sort_v1", next);
	};
	const [menuEntry, setMenuEntry] = useState<FileEntry | null>(null);
	const [metadataEntry, setMetadataEntry] = useState<FileEntry | null>(null);
	const [studioOpen, setStudioOpen] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const allCustomTags = useMemo(() => {
		const tagSet = /* @__PURE__ */ new Map();
		for (const st of Object.values(pdfStates)) for (const raw of st.tags || []) {
			const clean = raw.trim();
			if (clean && !tagSet.has(clean.toLowerCase())) tagSet.set(clean.toLowerCase(), clean);
		}
		return Array.from(tagSet.values()).sort(compareNatural);
	}, [pdfStates]);
	const visiblePdfs = useMemo(() => {
		let list = [...pdfEntries];
		if (tab === "starred") list = list.filter((e) => {
			var _pdfStates$e$id;
			return (_pdfStates$e$id = pdfStates[e.id]) === null || _pdfStates$e$id === undefined ? undefined : _pdfStates$e$id.starred;
		});
		if (selectedTag) {
			const targetLower = selectedTag.toLowerCase();
			list = list.filter((e) => {
				var _pdfStates$e$id2;
				return (((_pdfStates$e$id2 = pdfStates[e.id]) === null || _pdfStates$e$id2 === undefined ? undefined : _pdfStates$e$id2.tags) || []).some((t) => t.toLowerCase() === targetLower);
			});
		}
		if (searchQuery.trim()) {
			const q = searchQuery.toLowerCase();
			list = list.filter((e) => {
				const st = pdfStates[e.id];
				return e.name.toLowerCase().includes(q) || e.folderPath.toLowerCase().includes(q) || ((st === null || st === undefined ? undefined : st.author) || "").toLowerCase().includes(q) || ((st === null || st === undefined ? undefined : st.summaryNotes) || "").toLowerCase().includes(q) || ((st === null || st === undefined ? undefined : st.year) ? String(st.year).includes(q) : false) || ((st === null || st === undefined ? undefined : st.tags) || []).some((t) => t.toLowerCase().includes(q));
			});
		}
		return sortLibraryItems(list, sortState, {
			getLabel: (e) => e.name.replace(/\.pdf$/i, ""),
			getDateAdded: (e) => {
				var _pdfStates$e$id3;
				return ((_pdfStates$e$id3 = pdfStates[e.id]) === null || _pdfStates$e$id3 === undefined ? undefined : _pdfStates$e$id3.addedAt) || e.lastModified;
			},
			getYear: (e) => resolvePdfYear(e, pdfStates[e.id]).year,
			getSize: (e) => e.size
		});
	}, [
		pdfEntries,
		pdfStates,
		tab,
		selectedTag,
		searchQuery,
		sortState
	]);
	const formatShortDate = (ms: number) => {
		try {
			return new Date(ms).toLocaleDateString("en-US", {
				month: "short",
				day: "numeric",
				year: "numeric"
			});
		} catch {
			return "";
		}
	};
	const activePreset = PDF_THEME_PRESETS[activeTheme] || PDF_THEME_PRESETS["vinland-saga"];
	const activeAccent = activePreset.accentColor;
	return <div className={`relative flex h-full flex-col text-zinc-100 ${wallpaperActive ? "bg-transparent [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]" : "bg-black"}`}>
  <header className={`shrink-0 px-4 pt-3 pb-2 ${wallpaperActive ? "bg-black/35 backdrop-blur-md" : ""}`}>
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#dc2626]/40 bg-[#dc2626]/15">
          <FileText className="h-4 w-4 text-[#ef4444]" />
        </div>
        <span className="font-display text-lg font-semibold tracking-tight text-white">PDF Reader</span>
      </div>
      <div className="flex items-center gap-1">
        {gestureLockEnabled && lockPdfReader && isSecurityUnlocked && <button type="button" onClick={onLockNow} aria-label="Lock PDF Reader now" title="Lock PDF Reader now" className="flex min-h-[40px] items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25">
          <LockOpen className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Lock</span>
        </button>}
        <button type="button" onClick={onOpenSecuritySettings} aria-label="Gesture lock security settings" title="Gesture Lock Settings" className={`flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border transition-colors ${gestureLockEnabled && lockPdfReader ? isSecurityUnlocked ? "border-amber-400/35 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20" : "border-amber-400/60 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30" : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-900"}`}>
          {gestureLockEnabled && lockPdfReader && !isSecurityUnlocked ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => setStudioOpen((v) => !v)} aria-label="Open Universe Theme Studio" className="flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold text-white transition-all" style={{
										borderColor: activeAccent,
										backgroundColor: studioOpen ? activeAccent : "rgba(12, 16, 22, 0.85)",
										color: studioOpen ? "#09090b" : "#f4f4f5"
									}}>
          <Palette className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {activePreset.emblem}
            {" "}
            {activePreset.label}
          </span>
          <span className="sm:hidden">Themes</span>
        </button>
        <button type="button" onClick={onOpenPermissions} aria-label="Internal storage access" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-200 hover:bg-zinc-900">
          <FolderOpen className="h-5 w-5" />
        </button>
      </div>
    </div>
    <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 focus-within:border-[#5ea3ff]/70">
      <Search className="h-4 w-4 shrink-0 text-zinc-400" />
      <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search PDFs by name, author, tag, or notes..." aria-label="Search PDFs by name, author, tag, or notes" className="min-h-[42px] w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
      {searchQuery && <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-[11px] text-zinc-400">
          {visiblePdfs.length}
        </span>
        <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear PDF search" className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>}
    </div>
    <div className="mt-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
        <span className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[#5ea3ff]" />
          <span>Animated Universe Themes</span>
        </span>
        <button type="button" onClick={() => setStudioOpen((v) => !v)} className="font-mono text-[11px] font-semibold text-cyan-300 hover:text-cyan-200">
          {studioOpen ? "Hide Studio" : `Browse All (${UNIVERSE_THEME_ORDER.length})`}
        </button>
      </div>
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {UNIVERSE_THEME_ORDER.map((id) => {
								const t = PDF_THEME_PRESETS[id];
								const active = activeTheme === id;
								return <button key={id} type="button" onClick={() => onChangeTheme(id)} className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-all whitespace-nowrap" style={{
										borderColor: active ? t.accentColor : `${t.accentColor}60`,
										backgroundColor: active ? "rgba(14,20,28,0.98)" : "#09090b",
										color: "#f4f4f5",
										boxShadow: active ? `0 0 14px ${t.glowColor}` : "none"
									}}>
          <span>
            {t.emblem}
          </span>
          <span>
            {t.label}
          </span>
          {universeImages[id] && <Sparkles className="h-3 w-3" style={{ color: t.accentColor }} />}
        </button>;
							})}
      </div>
    </div>
  </header>
  {studioOpen && <div className="steady-scroll max-h-[65vh] shrink-0 overflow-y-auto border-b border-zinc-800 px-3 py-3 sm:px-4">
    <div className={isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl" : "mx-auto max-w-4xl"}>
      <UniverseThemeStudio activeTheme={activeTheme} universeImages={universeImages} generatingThemeId={generatingThemeId} aiError={aiError} onSelectTheme={onChangeTheme} onGenerateAiImage={onGenerateAiImage} onClearAiImage={onClearAiImage} onClose={() => setStudioOpen(false)} />
    </div>
  </div>}
  <div className="shrink-0 border-b border-zinc-900 px-4">
    <div className="no-scrollbar flex items-center gap-5 overflow-x-auto">
      {([
						{
							id: "recent",
							label: "Recent",
							icon: null
						},
						{
							id: "starred",
							label: "Starred",
							icon: null
						},
						{
							id: "device",
							label: "On device",
							icon: null
						},
						{
							id: "links",
							label: `Links${savedLinks.length > 0 ? ` (${savedLinks.length})` : ""}`,
							icon: <Link2 className="h-3.5 w-3.5" />
						},
						{
							id: "voices",
							label: `AI Voices (${voiceReaders.length})`,
							icon: <Headphones className="h-3.5 w-3.5" />
						}
					] as const).map((item) => {
						const active = tab === item.id;
						return <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`relative flex min-h-[44px] shrink-0 items-center gap-1.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${active ? "text-white" : "text-zinc-400 hover:text-zinc-200"}`}>
        {item.icon}
        <span>
          {item.label}
        </span>
        {active && <span className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-white" />}
      </button>;
					})}
    </div>
  </div>
  {tab !== "links" && tab !== "voices" && <div className="relative z-20 shrink-0 border-b border-zinc-900/80 px-4 py-2 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span className="font-mono text-xs text-zinc-400">
        {visiblePdfs.length}
        {" "}
        {visiblePdfs.length === 1 ? "document" : "documents"}
      </span>
      <SortControl value={sortState} onChange={handleSortChange} options={[
							"alpha",
							"dateAdded",
							"year",
							"size"
						]} accent="sky" compact />
    </div>
    {allCustomTags.length > 0 && <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
      <Tag className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
      <button type="button" onClick={() => setSelectedTag(null)} className={`min-h-[30px] shrink-0 rounded-lg px-2.5 text-xs font-medium ${selectedTag === null ? "bg-zinc-100 text-zinc-950" : "border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"}`}>All Tags</button>
      {allCustomTags.map((tag) => {
							const active = (selectedTag === null || selectedTag === undefined ? undefined : selectedTag.toLowerCase()) === tag.toLowerCase();
							return <button key={tag} type="button" onClick={() => setSelectedTag(active ? null : tag)} className={`min-h-[30px] shrink-0 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap ${active ? "bg-[#5ea3ff] text-zinc-950" : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"}`}>
        #
        {tag}
      </button>;
						})}
    </div>}
  </div>}
  <div className="steady-scroll flex-1 overflow-y-auto pb-28">
    {tab === "links" ? <PdfLinksPanel links={savedLinks} pdfEntries={pdfEntries} onSaveLink={onSaveLink} onDeleteLink={onDeleteLink} onOpenPdf={onOpenPdf} /> : tab === "voices" ? <AiVoiceReadersPanel readers={voiceReaders} activeReaderId={activeVoiceReaderId} ttsServerUrl={ttsServerUrl} onSaveTtsServerUrl={onSaveTtsServerUrl} onSelectActiveReader={onSelectVoiceReader} onSaveCustomReader={onSaveCustomVoiceReader} onDeleteCustomReader={onDeleteCustomVoiceReader} /> : visiblePdfs.length === 0 && libraryHydrating && !selectedTag && !searchQuery.trim() ? <div className="mx-auto max-w-4xl space-y-2 px-4 py-4">
      {[
						0,
						1,
						2,
						3
					].map((idx) => <div key={idx} className="flex min-h-[68px] items-center gap-3 rounded-xl px-3 py-2 opacity-60 animate-pulse">
        <div className="h-11 w-9 shrink-0 rounded-lg bg-zinc-800/80" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-2/5 rounded bg-zinc-800/80" />
          <div className="h-2.5 w-1/3 rounded bg-zinc-900/90" />
        </div>
      </div>)}
    </div> : visiblePdfs.length === 0 ? <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-[#5ea3ff]">
        <FileText className="h-7 w-7" />
      </div>
      <h2 className="mt-4 font-display text-lg font-semibold text-white">
        {tab === "starred" ? "No starred PDFs" : selectedTag || searchQuery.trim() ? "No matching PDFs" : "No PDFs loaded yet"}
      </h2>
      <p className="mt-1 max-w-sm text-sm text-zinc-400">
        {tab === "starred" ? "Star any PDF from your list to pin it here." : selectedTag || searchQuery.trim() ? "Clear the active search or tag filter to view all PDFs." : "Tap the blue + button to open PDFs from your phone, or connect your internal storage folder."}
      </p>
      <button type="button" onClick={() => {
								var _fileInputRef$current;
								return (_fileInputRef$current = fileInputRef.current) === null || _fileInputRef$current === undefined ? undefined : _fileInputRef$current.click();
							}} className="mt-5 flex min-h-[44px] items-center gap-2 rounded-xl bg-[#5ea3ff] px-5 text-sm font-semibold text-zinc-950 hover:bg-[#7cb5ff]">
        <Plus className="h-4 w-4" />
        <span>Open PDF from Device</span>
      </button>
    </div> : <div className={`divide-y divide-zinc-900 ${isPcLayout ? "mx-auto max-w-6xl xl:max-w-7xl" : "mx-auto max-w-4xl"}`}>
      {visiblePdfs.map((entry) => {
						const state = pdfStates[entry.id];
						const tags = (state === null || state === undefined ? undefined : state.tags) || [];
						const pdfYear = resolvePdfYear(entry, state).year;
						const addedStamp = formatShortAddedDate((state === null || state === undefined ? undefined : state.addedAt) || entry.lastModified);
						return <div key={entry.id} className="lightweight-row flex min-h-[76px] items-center gap-3.5 px-4 py-3 transition-colors hover:bg-zinc-950/80">
        <button type="button" onClick={() => onOpenPdf(entry)} className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none">
          <div className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-zinc-800 bg-zinc-950">
            {(state === null || state === undefined ? undefined : state.thumbnailUrl) ? <img src={state.thumbnailUrl} alt={entry.name} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <div className="flex h-full w-full flex-col items-center justify-center bg-[#180b0b]">
              <FileText className="h-5 w-5 text-[#ef4444]" />
              <span className="mt-0.5 font-mono text-[8px] font-bold text-[#ef4444]">PDF</span>
            </div>}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium text-white">
              {entry.name.replace(/\.pdf$/i, "")}
            </p>
            <p className="mt-0.5 truncate font-mono text-xs text-zinc-400">
              {state?.author ? `${state.author} · ` : ""}
              {sortState.field === "year" && pdfYear > 0 ? `${pdfYear} · ` : ""}
              {sortState.field === "size" ? `${formatBytes(entry.size)} · ` : ""}
              {sortState.field === "dateAdded" && addedStamp ? `Added ${addedStamp}` : state?.lastLeftAt ? `Left ${formatExactLeaveStamp(state.lastLeftAt)}` : `PDF · ${formatShortDate(entry.lastModified)}`}
              {sortState.field !== "size" ? ` · ${formatBytes(entry.size)}` : ""}
              {state?.totalPages ? ` · p.${state.currentPage || 1}/${state.totalPages}` : ""}
              {state?.readingDurationSec && state.readingDurationSec > 0 ? ` · ${formatReadingMinSec(state.readingDurationSec)}` : ""}
              {state?.bookmarks && state.bookmarks.length > 0 ? ` · ${state.bookmarks.length} bookmark${state.bookmarks.length === 1 ? "" : "s"}` : ""}
            </p>
            {(state === null || state === undefined ? undefined : state.summaryNotes) && <p className="mt-0.5 truncate text-xs text-zinc-400/90">
              {state.summaryNotes}
            </p>}
            {tags.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">
              {tags.slice(0, 5).map((t) => <span key={t} className="rounded-md border border-[#5ea3ff]/35 bg-[#5ea3ff]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#93c5fd]">
                #
                {t}
              </span>)}
              {tags.length > 5 && <span className="font-mono text-[10px] text-zinc-500">
                +
                {tags.length - 5}
              </span>}
            </div>}
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <button type="button" onClick={() => setMetadataEntry(entry)} aria-label={`Edit metadata for ${entry.name}`} title="Edit author, tags & notes" className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-[#5ea3ff]">
            <PenLine className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setMenuEntry(entry)} aria-label={`Options for ${entry.name}`} className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-white">
            <EllipsisVertical className="h-5 w-5" />
          </button>
        </div>
      </div>;
					})}
    </div>}
  </div>
  {tab !== "links" && tab !== "voices" && <button type="button" onClick={() => {
					var _fileInputRef$current2;
					return (_fileInputRef$current2 = fileInputRef.current) === null || _fileInputRef$current2 === undefined ? undefined : _fileInputRef$current2.click();
				}} aria-label="Open or add PDF" className="fixed bottom-20 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#5ea3ff] text-zinc-950 shadow-xl transition-transform hover:bg-[#7cb5ff] active:scale-95 sm:bottom-6 sm:right-6">
    <Plus className="h-7 w-7 stroke-[2.4]" />
  </button>}
  <input ref={fileInputRef} type="file" multiple accept="application/pdf,.pdf" className="hidden" onChange={(e) => {
					if (e.target.files && e.target.files.length > 0) onImportPdfFiles(e.target.files);
					e.target.value = "";
				}} />
  {menuEntry && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4" onClick={() => setMenuEntry(null)}>
    <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-[#141418] p-4 sm:rounded-2xl">
      <div className="mb-3 border-b border-zinc-800 pb-3">
        <p className="truncate text-sm font-semibold text-white">
          {menuEntry.name}
        </p>
        <p className="font-mono text-xs text-zinc-400">
          {"PDF · "}
          {formatBytes(menuEntry.size)}
        </p>
      </div>
      <div className="space-y-1">
        <button type="button" onClick={() => {
									const target = menuEntry;
									setMenuEntry(null);
									onOpenPdf(target);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <FileText className="h-4 w-4 text-[#5ea3ff]" />
          <span>Open PDF</span>
        </button>
        <button type="button" onClick={() => {
									const target = menuEntry;
									setMenuEntry(null);
									setMetadataEntry(target);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <PenLine className="h-4 w-4 text-[#5ea3ff]" />
          <span>Edit Metadata, Tags & Notes</span>
        </button>
        <button type="button" onClick={() => {
									onToggleStar(menuEntry.id);
									setMenuEntry(null);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-zinc-100 hover:bg-zinc-800">
          <Star className={`h-4 w-4 ${pdfStates[menuEntry.id]?.starred ? "fill-amber-400 text-amber-400" : "text-zinc-400"}`} />
          <span>
            {pdfStates[menuEntry.id]?.starred ? "Remove Star" : "Star Document"}
          </span>
        </button>
        <button type="button" onClick={() => {
									const target = menuEntry;
									setMenuEntry(null);
									onDeleteFile(target);
								}} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm text-red-400 hover:bg-red-950/40">
          <Trash2 className="h-4 w-4" />
          <span>Delete PDF</span>
        </button>
      </div>
    </div>
  </div>}
  <PdfMetadataModal open={Boolean(metadataEntry)} entry={metadataEntry} docState={metadataEntry ? pdfStates[metadataEntry.id] || null : null} suggestedTags={allCustomTags} linkedUrls={metadataEntry ? savedLinks.filter((l) => l.linkedPdfId === metadataEntry.id) : []} onClose={() => setMetadataEntry(null)} onSaveMetadata={onSavePdfMetadata} onOpenLinksTab={() => setTab("links")} />
</div>;
};
