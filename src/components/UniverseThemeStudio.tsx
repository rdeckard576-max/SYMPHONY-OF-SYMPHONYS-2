import { PDF_THEME_PRESETS, UNIVERSE_THEME_ORDER } from "../lib/pdfEngine";
import type { PdfThemeId } from "../types";
import { LoaderCircle, Sparkles, Trash2, X } from "lucide-react";
import { useState } from "react";

export const UniverseThemeStudio = ({ activeTheme, universeImages, generatingThemeId, aiError, onSelectTheme, onGenerateAiImage, onClearAiImage, onClose }: {
	activeTheme: PdfThemeId;
	universeImages: Partial<Record<PdfThemeId, string>>;
	generatingThemeId: PdfThemeId | null;
	aiError: string | null;
	onSelectTheme: (themeId: PdfThemeId) => void;
	onGenerateAiImage: (themeId: PdfThemeId, customPrompt?: string) => Promise<void> | void;
	onClearAiImage: (themeId: PdfThemeId) => void;
	onClose?: () => void;
}) => {
	const [customAiPrompt, setCustomAiPrompt] = useState("");
	const [searchTerm, setSearchTerm] = useState("");
	const activePreset = PDF_THEME_PRESETS[activeTheme] || PDF_THEME_PRESETS["vinland-saga"];
	const activeAiUrl = universeImages[activePreset.id];
	const isGeneratingCurrent = generatingThemeId === activePreset.id;
	const filteredUniverses = UNIVERSE_THEME_ORDER.filter((id) => {
		if (!searchTerm.trim()) return true;
		const p = PDF_THEME_PRESETS[id];
		const q = searchTerm.toLowerCase();
		return p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q);
	});
	return <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-b from-[#07191d] via-[#091117] to-[#08090d] p-4 shadow-2xl">
  <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
    <div className="flex items-center gap-2.5">
      <span className="h-4 w-1 rounded-full bg-cyan-400" />
      <h3 className="font-mono text-sm font-semibold tracking-[0.14em] text-zinc-100 uppercase">UNIVERSE THEMES & STYLE</h3>
    </div>
    {onClose && <button type="button" onClick={onClose} aria-label="Close theme studio" className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white">
      <X className="h-4 w-4" />
    </button>}
  </div>
  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
    <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-amber-300/90 uppercase">
      UNIVERSES (
      {filteredUniverses.length}
      )
    </span>
    <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Filter universe (e.g. Dune, Arcane...)" className="min-h-[36px] w-full rounded-lg border border-white/10 bg-black/45 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50 focus:outline-none sm:w-64" />
  </div>
  <div className="mt-3 flex flex-wrap gap-2">
    {filteredUniverses.map((id) => {
					const preset = PDF_THEME_PRESETS[id];
					const active = activePreset.id === id;
					const hasAiArt = Boolean(universeImages[id]);
					return <button key={id} type="button" onClick={() => onSelectTheme(id)} className="flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-[13px] font-semibold transition-all whitespace-nowrap" style={{
							borderColor: active ? preset.accentColor : `${preset.accentColor}75`,
							backgroundColor: active ? "rgba(14, 21, 30, 0.98)" : "rgba(10, 14, 19, 0.88)",
							color: "#f8fafc",
							boxShadow: active ? `0 0 18px ${preset.glowColor}, inset 0 0 10px ${preset.accentColor}28` : "none"
						}}>
      <span aria-hidden="true">
        {preset.emblem}
      </span>
      <span>
        {preset.label}
      </span>
      {hasAiArt && <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: preset.accentColor }} />}
    </button>;
				})}
  </div>
  <div className="mt-4 rounded-xl border border-white/10 bg-black/45 p-3.5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-base">
            {activePreset.emblem}
          </span>
          <p className="text-sm font-semibold text-white">
            {activePreset.label}
            {" · AI Universe Art"}
          </p>
        </div>
        <p className="mt-0.5 text-xs text-zinc-400">
          {activePreset.subtitle}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {activeAiUrl && <button type="button" onClick={() => onClearAiImage(activePreset.id)} aria-label="Remove generated universe art" className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-300 hover:bg-zinc-800">
          <Trash2 className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>}
        <button type="button" disabled={Boolean(generatingThemeId)} onClick={() => void onGenerateAiImage(activePreset.id, customAiPrompt.trim() ? customAiPrompt.trim() : undefined)} className="flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold text-zinc-950 transition-opacity disabled:opacity-50" style={{ backgroundColor: activePreset.accentColor }}>
          {isGeneratingCurrent ? <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            <span>Generating...</span>
          </> : <>
            <Sparkles className="h-4 w-4" />
            <span>
              {activeAiUrl ? "Regenerate AI Image" : "Generate AI Image"}
            </span>
          </>}
        </button>
      </div>
    </div>
    <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
      <input type="text" value={customAiPrompt} onChange={(e) => setCustomAiPrompt(e.target.value)} placeholder={`Optional custom scene prompt for ${activePreset.label}...`} className="min-h-[38px] flex-1 rounded-lg border border-white/10 bg-zinc-950/90 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50 focus:outline-none" />
      {activeAiUrl && <div className="flex items-center gap-2">
        <img src={activeAiUrl} alt={`${activePreset.label} AI preview`} className="h-10 w-18 rounded-md border border-white/15 object-cover" />
        <span className="font-mono text-[11px] text-emerald-300">Active Backdrop</span>
      </div>}
    </div>
    {aiError && <p className="mt-2 text-xs text-rose-300">
      {aiError}
    </p>}
  </div>
</div>;
};
