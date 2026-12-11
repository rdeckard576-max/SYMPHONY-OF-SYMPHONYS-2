import { resolveEntryFile } from "../lib/fileSystem";
import { parseAudioFileTags } from "../lib/id3";
import type { FileEntry, TrackMetadata } from "../types";
import { Check, Download, FileText, ImagePlus, Music, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const TAGGABLE_EXPORT_EXTS = new Set([
	"mp3",
	"flac",
	"fla",
	"wav",
	"m4a",
	"m4b",
	"mp4",
	"alac",
	"ogg",
	"oga",
	"opus",
	"wma"
]);
export const ArtworkEditorModal = ({ open, entry, trackMeta, deviceImages, onClose, onSaveMetadata }: {
	open: boolean;
	entry: FileEntry | null;
	trackMeta: TrackMetadata | null | undefined;
	deviceImages: FileEntry[];
	onClose: () => void;
	onSaveMetadata: (id: string, data: {
		title: string;
		artist: string;
		album: string;
		genre: string;
		year?: number;
		lyrics: string;
		coverBlob?: Blob | null;
		exportCopy?: boolean;
	}) => Promise<{ wroteToStorage?: boolean; storageLocation?: string; exportedCopy?: boolean } | void>;
}) => {
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const lyricsFileInputRef = useRef<HTMLInputElement | null>(null);
	const [title, setTitle] = useState("");
	const [artist, setArtist] = useState("");
	const [album, setAlbum] = useState("");
	const [genre, setGenre] = useState("");
	const [yearInput, setYearInput] = useState("");
	const [lyricsInput, setLyricsInput] = useState("");
	const [previewUrl, setPreviewUrl] = useState<string | undefined>(undefined);
	const [pendingBlob, setPendingBlob] = useState<Blob | null | undefined>(undefined);
	const [saving, setSaving] = useState(false);
	const [statusMessage, setStatusMessage] = useState<string | null>(null);
	const [showDeviceGallery, setShowDeviceGallery] = useState(false);
	useEffect(() => {
		let active = true;
		if (open && entry && trackMeta) {
			setTitle(trackMeta.title || entry.name.replace(/\.[^.]+$/, ""));
			setArtist(trackMeta.artist === "<unknown>" ? "" : trackMeta.artist || "");
			setAlbum(trackMeta.album || entry.folderPath.split("/").pop() || "");
			setGenre(trackMeta.genre || "");
			setYearInput(trackMeta.year ? String(trackMeta.year) : "");
			const initialLyrics = trackMeta.lyrics || "";
			setLyricsInput(initialLyrics);
			setPreviewUrl(trackMeta.coverUrl);
			setPendingBlob(undefined);
			setStatusMessage(null);
			setShowDeviceGallery(false);
			if (!initialLyrics) resolveEntryFile(entry).then(async (file) => {
				if (!active || !file) return;
				const parsed = await parseAudioFileTags(file).catch(() => null);
				const parsedLyrics = parsed?.lyrics;
				if (!active || !parsedLyrics) return;
				setLyricsInput((prev) => prev ? prev : parsedLyrics);
			});
		}
		return () => {
			active = false;
		};
	}, [
		open,
		entry,
		trackMeta
	]);
	useEffect(() => {
		return () => {
			if (previewUrl && previewUrl.startsWith("blob:") && previewUrl !== (trackMeta === null || trackMeta === undefined ? undefined : trackMeta.coverUrl)) URL.revokeObjectURL(previewUrl);
		};
	}, [previewUrl, trackMeta === null || trackMeta === undefined ? undefined : trackMeta.coverUrl]);
	if (!open || !entry || !trackMeta) return null;
	const canExportTaggedCopy = TAGGABLE_EXPORT_EXTS.has(entry.extension.toLowerCase());
	const hasDirectStorageAccess = Boolean(entry.nativePath || entry.handle);
	const handleSelectLocalImage = (file: File) => {
		const url = URL.createObjectURL(file);
		setPreviewUrl(url);
		setPendingBlob(file);
		setShowDeviceGallery(false);
		setStatusMessage(null);
	};
	const handlePickFromDeviceEntry = async (imgEntry: FileEntry) => {
		const f = await resolveEntryFile(imgEntry);
		if (f) handleSelectLocalImage(f);
	};
	const handleImportLyricsFile = async (file: File) => {
		try {
			const text = await file.text();
			setLyricsInput(text.replace(/^\uFEFF/, "").trim());
			setStatusMessage(`Loaded lyrics from ${file.name}`);
		} catch {
			setStatusMessage("Could not read lyrics file.");
		}
	};
	const handleSave = async (alsoExportFile = false) => {
		setSaving(true);
		setStatusMessage(null);
		try {
			const trimmedYear = yearInput.trim();
			const parsedYearNum = trimmedYear ? Number(trimmedYear) : NaN;
			const validYear = Number.isInteger(parsedYearNum) && parsedYearNum >= 1900 && parsedYearNum <= 2099 ? parsedYearNum : undefined;
			const res = await onSaveMetadata(entry.id, {
				title: title.trim() || entry.name.replace(/\.[^.]+$/, ""),
				artist: artist.trim() || "<unknown>",
				album: album.trim(),
				genre: genre.trim(),
				year: validYear,
				lyrics: lyricsInput.trim(),
				coverBlob: pendingBlob,
				exportCopy: alsoExportFile
			});
			if (res && res.wroteToStorage) setStatusMessage(res.storageLocation ? `Saved artwork, tags & lyrics to ${res.storageLocation} (song date preserved).` : "Saved artwork, tags & lyrics directly to internal storage (song date preserved).");
			else if (res && res.exportedCopy) setStatusMessage("Saved in library and exported updated audio file (song date preserved).");
			else setStatusMessage("Artwork, tags & lyrics updated in your library (song date preserved).");
			setTimeout(() => {
				onClose();
			}, 650);
		} finally {
			setSaving(false);
		}
	};
	return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Modify audio artwork and tags">
  <div className="steady-scroll max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-800 bg-[#121215] text-zinc-100 sm:rounded-2xl">
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-800 bg-[#121215]/95 px-5 py-3.5 backdrop-blur-md">
      <h2 className="font-display text-base font-semibold text-white">Modify Audio Artwork & Tags</h2>
      <button type="button" onClick={onClose} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="Close">
        <X className="h-5 w-5" />
      </button>
    </div>
    <div className="space-y-5 p-5">
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 flex items-center justify-center">
          {previewUrl ? <img src={previewUrl} alt={title} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-10 w-10 text-zinc-600" />}
        </div>
        <div className="flex w-full flex-col gap-2">
          <button type="button" onClick={() => {
											var _fileInputRef$current;
											return (_fileInputRef$current = fileInputRef.current) === null || _fileInputRef$current === undefined ? undefined : _fileInputRef$current.click();
										}} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 transition-colors">
            <ImagePlus className="h-4 w-4" />
            <span>Pick Photo / Art from Phone</span>
          </button>
          {deviceImages.length > 0 && <button type="button" onClick={() => setShowDeviceGallery((v) => !v)} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors">
            <span>
              {showDeviceGallery ? "Hide Internal Photos" : `Choose from Internal Photos (${deviceImages.length})`}
            </span>
          </button>}
          {previewUrl && <button type="button" onClick={() => {
											setPreviewUrl(undefined);
											setPendingBlob(null);
										}} className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-transparent px-3 py-1.5 text-xs font-medium text-zinc-400 hover:border-red-500/40 hover:text-red-400">
            <Trash2 className="h-3.5 w-3.5" />
            <span>Remove Artwork</span>
          </button>}
        </div>
        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
									var _e$target$files;
									const file = (_e$target$files = e.target.files) === null || _e$target$files === undefined ? undefined : _e$target$files[0];
									if (file) handleSelectLocalImage(file);
									e.target.value = "";
								}} />
      </div>
      {showDeviceGallery && deviceImages.length > 0 && <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
        <p className="mb-2 text-xs text-zinc-400">Select any image from your connected internal storage:</p>
        <div className="grid max-h-40 grid-cols-4 gap-2 overflow-y-auto steady-scroll">
          {deviceImages.slice(0, 40).map((img) => <DeviceThumb key={img.id} entry={img} onSelect={() => handlePickFromDeviceEntry(img)} />)}
        </div>
      </div>}
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-400">Title</label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder="Track title" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">Artist</label>
            <input type="text" value={artist} onChange={(e) => setArtist(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder="Artist name" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">Album</label>
            <input type="text" value={album} onChange={(e) => setAlbum(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder="Album name" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-zinc-400">Genre</label>
            <input type="text" list="kurodeck-genre-suggestions" value={genre} onChange={(e) => setGenre(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder="e.g. Rock, Anime, Soundtrack, Classical" />
            <datalist id="kurodeck-genre-suggestions">
              <option value="Classical" />
              <option value="Soundtrack" />
              <option value="Anime" />
              <option value="Rock" />
              <option value="Metal" />
              <option value="Hip-Hop" />
              <option value="Pop" />
              <option value="Electronic" />
              <option value="Jazz" />
              <option value="Lo-Fi" />
              <option value="Ambient" />
              <option value="Indie" />
            </datalist>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">Year</label>
            <input type="number" inputMode="numeric" min={1900} max={2099} value={yearInput} onChange={(e) => setYearInput(e.target.value.slice(0, 4))} className="min-h-[44px] w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 font-mono text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder="e.g. 2024" />
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
              <FileText className="h-3.5 w-3.5 text-amber-400" />
              <span>Lyrics (plain text or synced .lrc)</span>
            </label>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => {
												var _lyricsFileInputRef$c;
												return (_lyricsFileInputRef$c = lyricsFileInputRef.current) === null || _lyricsFileInputRef$c === undefined ? undefined : _lyricsFileInputRef$c.click();
											}} className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800">
                <Upload className="h-3 w-3" />
                <span>Import .lrc / .txt</span>
              </button>
              {lyricsInput.trim().length > 0 && <button type="button" onClick={() => setLyricsInput("")} className="rounded-lg border border-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-400 hover:border-red-500/40 hover:text-red-400">Clear</button>}
            </div>
            <input ref={lyricsFileInputRef} type="file" accept=".lrc,.txt,text/plain" className="hidden" onChange={(e) => {
											var _e$target$files2;
											const file = (_e$target$files2 = e.target.files) === null || _e$target$files2 === undefined ? undefined : _e$target$files2[0];
											if (file) handleImportLyricsFile(file);
											e.target.value = "";
										}} />
          </div>
          <textarea rows={4} value={lyricsInput} onChange={(e) => setLyricsInput(e.target.value)} className="steady-scroll w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-100 focus:border-violet-500 focus:outline-none" placeholder="Paste song lyrics or timestamped .lrc lines (e.g. [00:15.20] First line)..." />
        </div>
      </div>
      {statusMessage && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
        {statusMessage}
      </p>}
      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <button type="button" disabled={saving} onClick={() => void handleSave(false)} className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
          <Check className="h-4 w-4" />
          <span>
            {saving ? "Saving..." : hasDirectStorageAccess ? "Save to Device Storage (Keep Date)" : "Save Artwork, Tags & Lyrics"}
          </span>
        </button>
        {canExportTaggedCopy && !hasDirectStorageAccess && <button type="button" disabled={saving} onClick={() => void handleSave(true)} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50" title="Download audio file with updated embedded cover art, tags & lyrics">
          <Download className="h-4 w-4" />
          <span>
            Export .
            {entry.extension.toUpperCase()}
          </span>
        </button>}
      </div>
    </div>
  </div>
</div>;
};
const DeviceThumb = ({ entry, onSelect }: {
	entry: FileEntry;
	onSelect: () => void;
}) => {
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
	return <button type="button" onClick={onSelect} className="aspect-square w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 hover:border-violet-500 focus:outline-none" title={entry.name}>
  {url ? <img src={url} alt={entry.name} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <div className="h-full w-full bg-zinc-900" />}
</button>;
};
