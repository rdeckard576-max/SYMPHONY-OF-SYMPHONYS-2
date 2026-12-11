import { DEFAULT_EQUALIZER_CONFIG, EQ_BAND_FREQUENCIES, EQ_BAND_LABELS, EQ_PRESETS } from "../lib/audioDsp";
import { openNativeSystemEqualizer } from "../lib/mediaNotification";
import { isNativeAndroidStorageAvailable } from "../lib/nativeStorage";
import type { AudioEngineSettings, DecoderChoice, EqualizerSource, ScreenOffBehavior } from "../types";
import { ArrowLeft, Check, RotateCcw, Search, SlidersVertical, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

const AUDIO_FOCUS_OPTIONS: Array<{ level: 1 | 2 | 3 | 4; title: string; desc: string }> = [
	{
		level: 1,
		title: "Level 1",
		desc: "Ignore audio focus. Keep playing continuously alongside other apps or notifications."
	},
	{
		level: 2,
		title: "Level 2",
		desc: "Lower volume temporarily on short notifications; keep playing if another player starts."
	},
	{
		level: 3,
		title: "Level 3",
		desc: "Lower volume on notifications and pause when another app takes audio focus."
	},
	{
		level: 4,
		title: "Level 4",
		desc: "Pause for other media or calls, duck on notifications, and auto-resume after transient interruptions."
	}
];
const DECODER_OPTIONS: Array<{ id: DecoderChoice; label: string; desc: string }> = [
	{
		id: "system",
		label: "System decoder",
		desc: "Use device hardware/OS decoder first, falling back to universal decoder only if needed."
	},
	{
		id: "ffmpeg",
		label: "Universal FFmpeg decoder",
		desc: "Decode via built-in FFmpeg engine for maximum codec compatibility (ALAC, WMA, APE, DTS, AC-3)."
	},
	{
		id: "hybrid",
		label: "Hybrid (Auto)",
		desc: "Automatically pick System or Universal FFmpeg decoder based on audio file format."
	}
];
const SCREEN_OFF_OPTIONS: Array<{ id: ScreenOffBehavior; label: string; desc: string }> = [
	{
		id: "pause-inactive",
		label: "Pause when idle & screen turns off",
		desc: "Let the phone screen turn off naturally and pause audio/video if you haven't touched the screen. Quick power-button lock right after pressing Play still keeps music going."
	},
	{
		id: "pause-always",
		label: "Always pause on screen off",
		desc: "Immediately pause audio and video whenever the phone screen turns off."
	},
	{
		id: "keep-playing",
		label: "Keep playing with screen off",
		desc: "Let the phone screen turn off naturally while continuing background audio playback."
	}
];
const VioletSwitch = ({ checked, onToggle, label }: { checked: boolean; onToggle: () => void; label: string }) => <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onToggle} className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors ${checked ? "bg-violet-500/45" : "bg-zinc-700"}`}>
  <span className={`h-6 w-6 rounded-full shadow-md transition-transform ${checked ? "translate-x-4 bg-violet-500" : "-translate-x-0.5 bg-zinc-300"}`} />
</button>;
const VioletSlider = ({ value, min, max, step = 1, ariaLabel, onChange }: {
	value: number;
	min: number;
	max: number;
	step?: number;
	ariaLabel: string;
	onChange: (val: number) => void;
}) => {
	const pct = max > min ? Math.min(100, Math.max(0, (value - min) / (max - min) * 100)) : 0;
	return <div className="relative flex h-7 w-full items-center">
  <div className="pointer-events-none absolute right-0 left-0 h-[3px] rounded-full bg-zinc-700/90">
    <div className="h-full rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
  </div>
  <div className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 rounded-full bg-violet-500 shadow" style={{ left: `${pct}%` }} />
  <input type="range" min={min} max={max} step={step} value={value} aria-label={ariaLabel} onChange={(e) => onChange(Number(e.target.value))} className="relative z-10 h-7 w-full cursor-pointer opacity-0" />
</div>;
};
const FadeControlRow = ({ title, enabled, ms, ariaLabel, onSetEnabled, onSetMs }: {
	title: string;
	enabled: boolean;
	ms: number;
	ariaLabel: string;
	onSetEnabled: (enabled: boolean) => void;
	onSetMs: (ms: number) => void;
}) => {
	const [customOpen, setCustomOpen] = useState(false);
	const [customDraft, setCustomDraft] = useState(() => String(ms || 4e3));
	useEffect(() => {
		setCustomDraft(String(ms || 4e3));
	}, [ms]);
	const commitCustomDraft = () => {
		const parsed = Math.round(Number(customDraft));
		if (!Number.isFinite(parsed)) {
			setCustomDraft(String(ms || 4e3));
			return;
		}
		const clamped = Math.min(15e3, Math.max(50, parsed));
		onSetEnabled(true);
		onSetMs(clamped);
		setCustomDraft(String(clamped));
	};
	const sliderMax = Math.max(5e3, ms);
	return <div className="px-6 py-4">
  <div className="flex items-center justify-between gap-3">
    <p className="text-[16px] font-normal text-white">
      {title}
    </p>
    <span className="shrink-0 text-sm text-zinc-400 tabular-nums">
      {enabled ? `${ms} ms` : "Off"}
    </span>
  </div>
  <div className="mt-3 grid grid-cols-3 gap-2">
    <button type="button" onClick={() => {
							setCustomOpen(false);
							onSetEnabled(false);
						}} className={`min-h-[36px] rounded-lg border text-xs font-medium transition-colors ${!enabled ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-900 hover:text-white"}`}>Off</button>
    <button type="button" onClick={() => {
							setCustomOpen(false);
							onSetEnabled(true);
							if (ms <= 0) onSetMs(4e3);
						}} className={`min-h-[36px] rounded-lg border text-xs font-medium transition-colors ${enabled && !customOpen ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-900 hover:text-white"}`}>On</button>
    <button type="button" onClick={() => {
							onSetEnabled(true);
							if (ms <= 0) {
								onSetMs(4e3);
								setCustomDraft("4000");
							} else setCustomDraft(String(ms));
							setCustomOpen((prev) => !prev);
						}} className={`min-h-[36px] rounded-lg border text-xs font-medium transition-colors ${enabled && customOpen ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-900 hover:text-white"}`}>Custom</button>
  </div>
  {enabled && <div className="mt-3 space-y-3">
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <VioletSlider value={ms} min={100} max={sliderMax} step={100} ariaLabel={ariaLabel} onChange={(val) => onSetMs(val)} />
      </div>
      <span className="w-16 shrink-0 text-right text-sm text-zinc-400 tabular-nums">
        {ms}
        {" ms"}
      </span>
    </div>
    {customOpen && <div className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-[#0b0b0e] p-3">
      <div className="flex items-center gap-2">
        <input type="number" min={50} max={15e3} step={50} value={customDraft} onChange={(e) => setCustomDraft(e.target.value)} onKeyDown={(e) => {
									if (e.key === "Enter") commitCustomDraft();
								}} aria-label={`${ariaLabel} custom milliseconds`} className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-sm text-white focus:border-violet-500 focus:outline-none" />
        <span className="text-xs text-zinc-400">ms</span>
        <button type="button" onClick={commitCustomDraft} className="min-h-[34px] rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500">Apply</button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {[
							500,
							1500,
							3e3,
							5e3
						].map((preset) => <button key={preset} type="button" onClick={() => {
								onSetEnabled(true);
								onSetMs(preset);
								setCustomDraft(String(preset));
							}} className={`min-h-[30px] rounded-lg border font-mono text-[11px] font-medium transition-colors ${ms === preset ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"}`}>
          {preset}
          {" ms"}
        </button>)}
      </div>
    </div>}
  </div>}
</div>;
};
export type AudioSettingsSubView = "main" | "speed-pitch" | "equalizer";

export const AudioSettingsModal = ({ open, initialSubView = "main", settings, onUpdateSettings, onClose, onShowToast }: {
	open: boolean;
	initialSubView?: AudioSettingsSubView;
	settings: AudioEngineSettings;
	onUpdateSettings: (next: AudioEngineSettings) => void;
	onClose: () => void;
	onShowToast?: (msg: string) => void;
}) => {
	const [searchOpen, setSearchOpen] = useState(false);
	const [searchQuery, setSearchQuery] = useState("");
	const [activeSubView, setActiveSubView] = useState<AudioSettingsSubView>(initialSubView);
	const [activePicker, setActivePicker] = useState<"focus" | "decoder" | "eq-source" | "screen-off" | null>(null);
	useEffect(() => {
		if (open) {
			setActiveSubView(initialSubView);
			setActivePicker(null);
			setSearchOpen(false);
			setSearchQuery("");
		}
	}, [open, initialSubView]);
	const query = searchQuery.trim().toLowerCase();
	const matches = useMemo(() => (text: string) => !query || text.toLowerCase().includes(query), [query]);
	if (!open) return null;
	const decoderLabel = DECODER_OPTIONS.find((d) => d.id === settings.decoder)?.label || "System decoder";
	const eqSourceLabel = settings.equalizerToUse === "system" ? "System Equalizer" : "Fang of Justice Equalizer";
	const screenOffBehavior = settings.screenOffBehavior ?? "pause-inactive";
	const screenOffLabel = SCREEN_OFF_OPTIONS.find((o) => o.id === screenOffBehavior)?.label || "Pause when idle & screen turns off";
	const speedPitchSummary = `${settings.playbackSpeed.toFixed(2)}× · ${settings.pitchSemitones === 0 ? "Normal pitch" : `${settings.pitchSemitones > 0 ? "+" : ""}${settings.pitchSemitones} st`}`;
	const handleOpenEqSettings = async () => {
		if (settings.equalizerToUse === "system") {
			if (isNativeAndroidStorageAvailable()) {
				if (await openNativeSystemEqualizer()) return;
			}
			onShowToast === null || onShowToast === undefined || onShowToast("System Equalizer panel unavailable — using Fang of Justice Equalizer");
		}
		setActiveSubView("equalizer");
	};
	return <div className="fixed inset-0 z-[65] flex items-stretch justify-center bg-black/85 sm:items-center sm:p-4" onClick={onClose}>
  <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Audio settings" className="flex h-full w-full flex-col bg-[#000000] text-zinc-100 sm:h-auto sm:max-h-[88dvh] sm:max-w-lg sm:overflow-hidden sm:rounded-2xl sm:border sm:border-zinc-800 sm:bg-[#070709]">
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-900 bg-[#0d0d10] px-2">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => {
								if (activeSubView !== "main") setActiveSubView("main");
								else onClose();
							}} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 hover:bg-zinc-800">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="text-lg font-medium tracking-tight text-white">
          {activeSubView === "speed-pitch" ? "Play speed and Pitch" : activeSubView === "equalizer" ? "Fang of Justice Equalizer" : "Audio"}
        </h2>
      </div>
      {activeSubView === "main" && <button type="button" onClick={() => {
							setSearchOpen((o) => !o);
							if (searchOpen) setSearchQuery("");
						}} aria-label="Search audio settings" className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-300 hover:bg-zinc-800">
        {searchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
      </button>}
    </header>
    {activeSubView === "main" && searchOpen && <div className="border-b border-zinc-900 bg-[#0b0b0e] px-4 py-2.5">
      <input type="search" autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search audio settings..." className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none" />
    </div>}
    {activeSubView === "main" && <div className="steady-scroll flex-1 overflow-y-auto bg-[#000000]">
      <div className="divide-y divide-zinc-900/70">
        <div className="py-1">
          {matches("play speed and pitch playback rate semitones") && <button type="button" onClick={() => setActiveSubView("speed-pitch")} className="flex w-full items-center justify-between px-6 py-4 text-left hover:bg-zinc-900/50">
            <div>
              <p className="text-[16px] font-normal text-white">Play speed and Pitch</p>
              {(settings.playbackSpeed !== 1 || settings.pitchSemitones !== 0) && <p className="mt-0.5 text-xs text-zinc-400">
                {speedPitchSummary}
              </p>}
            </div>
          </button>}
          {matches("audio focus level 1 2 3 4") && <button type="button" onClick={() => setActivePicker("focus")} className="flex w-full flex-col px-6 py-4 text-left hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Audio focus</p>
            <p className="mt-0.5 text-sm text-zinc-400">
              {"Level "}
              {settings.audioFocusLevel}
            </p>
          </button>}
          {matches("gapless playback") && <div onClick={() => onUpdateSettings({
											...settings,
											gaplessPlayback: !settings.gaplessPlayback
										})} className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4 hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Gapless playback</p>
            <VioletSwitch checked={settings.gaplessPlayback} onToggle={() => onUpdateSettings({
												...settings,
												gaplessPlayback: !settings.gaplessPlayback
											})} label="Gapless playback" />
          </div>}
          {matches("fade-in volume when play fade in off on custom") && <FadeControlRow title="Fade-in volume when play" enabled={settings.fadeInEnabled} ms={settings.fadeInMs} ariaLabel="Fade-in volume when play" onSetEnabled={(nextEnabled) => onUpdateSettings({
											...settings,
											fadeInEnabled: nextEnabled
										})} onSetMs={(nextMs) => onUpdateSettings({
											...settings,
											fadeInMs: nextMs
										})} />}
          {matches("fade-out volume when pause fade out off on custom") && <FadeControlRow title="Fade-out volume when pause" enabled={settings.fadeOutEnabled} ms={settings.fadeOutMs} ariaLabel="Fade-out volume when pause" onSetEnabled={(nextEnabled) => onUpdateSettings({
											...settings,
											fadeOutEnabled: nextEnabled
										})} onSetMs={(nextMs) => onUpdateSettings({
											...settings,
											fadeOutMs: nextMs
										})} />}
          {matches("natural screen-off sleep inactive idle turn off timeout power") && <button type="button" onClick={() => setActivePicker("screen-off")} className="flex w-full flex-col px-6 py-4 text-left hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Natural Screen-Off & Sleep</p>
            <p className="mt-0.5 text-sm text-zinc-400">
              {screenOffLabel}
            </p>
          </button>}
        </div>
        {matches("decoder system ffmpeg hybrid") && <div className="pt-4 pb-2">
          <p className="px-6 pb-2 text-sm font-medium text-violet-400">Decoder</p>
          <button type="button" onClick={() => setActivePicker("decoder")} className="flex w-full flex-col px-6 py-3.5 text-left hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Decoder</p>
            <p className="mt-0.5 text-sm text-zinc-400">
              {decoderLabel}
            </p>
          </button>
        </div>}
        {(matches("equalizer to use") || matches("equalizer settings")) && <div className="pt-4 pb-2">
          <p className="px-6 pb-2 text-sm font-medium text-violet-400">Equalizer</p>
          {matches("equalizer to use") && <button type="button" onClick={() => setActivePicker("eq-source")} className="flex w-full flex-col px-6 py-3.5 text-left hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Equalizer to use</p>
            <p className="mt-0.5 text-sm text-zinc-400">
              {eqSourceLabel}
            </p>
          </button>}
          {matches("equalizer settings") && <button type="button" onClick={() => void handleOpenEqSettings()} className="flex w-full flex-col px-6 py-3.5 text-left hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Fang of Justice Equalizer</p>
            <p className="mt-0.5 text-sm text-zinc-400">
              Settings for Fang of Justice equalizer
              {settings.equalizer.enabled ? ` · ${settings.equalizer.preset}` : ""}
            </p>
          </button>}
        </div>}
        {(matches("do not allow playback if audio volume is 0") || matches("pause when audio is muted") || matches("resume when audio is un-muted")) && <div className="pt-4 pb-8">
          <p className="px-6 pb-2 text-sm font-medium text-violet-400">Volume</p>
          {matches("do not allow playback if audio volume is 0") && <div onClick={() => onUpdateSettings({
											...settings,
											disallowPlayAtZeroVolume: !settings.disallowPlayAtZeroVolume
										})} className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4 hover:bg-zinc-900/50">
            <p className="text-[16px] leading-snug font-normal text-white">Do not allow playback if audio volume is 0</p>
            <VioletSwitch checked={settings.disallowPlayAtZeroVolume} onToggle={() => onUpdateSettings({
												...settings,
												disallowPlayAtZeroVolume: !settings.disallowPlayAtZeroVolume
											})} label="Do not allow playback if audio volume is 0" />
          </div>}
          {matches("pause when audio is muted") && <div onClick={() => onUpdateSettings({
											...settings,
											pauseWhenMuted: !settings.pauseWhenMuted
										})} className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4 hover:bg-zinc-900/50">
            <p className="text-[16px] font-normal text-white">Pause when audio is muted</p>
            <VioletSwitch checked={settings.pauseWhenMuted} onToggle={() => onUpdateSettings({
												...settings,
												pauseWhenMuted: !settings.pauseWhenMuted
											})} label="Pause when audio is muted" />
          </div>}
          {matches("resume when audio is un-muted") && <div onClick={() => onUpdateSettings({
											...settings,
											resumeWhenUnmuted: !settings.resumeWhenUnmuted
										})} className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4 hover:bg-zinc-900/50">
            <div className="min-w-0 pr-2">
              <p className="text-[16px] leading-snug font-normal text-white">Resume when audio is un-muted</p>
              <p className="mt-0.5 text-sm leading-snug text-zinc-400">If playback was paused previously because audio was muted</p>
            </div>
            <button type="button" role="checkbox" aria-checked={settings.resumeWhenUnmuted} aria-label="Resume when audio is un-muted" onClick={(e) => {
												e.stopPropagation();
												onUpdateSettings({
													...settings,
													resumeWhenUnmuted: !settings.resumeWhenUnmuted
												});
											}} className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${settings.resumeWhenUnmuted ? "border-violet-500 bg-violet-500 text-black" : "border-zinc-500 bg-transparent text-transparent"}`}>
              <Check className="h-3.5 w-3.5 stroke-[3]" />
            </button>
          </div>}
        </div>}
      </div>
    </div>}
    {activeSubView === "speed-pitch" && <div className="steady-scroll flex-1 space-y-6 overflow-y-auto bg-[#000000] p-6">
      <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-white">Playback speed</span>
          <span className="font-mono text-sm font-semibold text-violet-400">
            {settings.playbackSpeed.toFixed(2)}
            ×
          </span>
        </div>
        <VioletSlider value={settings.playbackSpeed} min={.5} max={2.5} step={.05} ariaLabel="Playback speed" onChange={(val) => onUpdateSettings({
										...settings,
										playbackSpeed: val
									})} />
        <div className="grid grid-cols-5 gap-1.5 pt-1">
          {[
										.75,
										1,
										1.25,
										1.5,
										2
									].map((spd) => <button key={spd} type="button" onClick={() => onUpdateSettings({
											...settings,
											playbackSpeed: spd
										})} className={`min-h-[34px] rounded-xl border font-mono text-xs font-medium ${Math.abs(settings.playbackSpeed - spd) < .02 ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"}`}>
            {spd}
            ×
          </button>)}
        </div>
      </div>
      <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-white">Pitch shift</span>
          <span className="font-mono text-sm font-semibold text-violet-400">
            {settings.pitchSemitones > 0 ? "+" : ""}
            {settings.pitchSemitones}
            {" st"}
          </span>
        </div>
        <VioletSlider value={settings.pitchSemitones} min={-12} max={12} step={1} ariaLabel="Pitch shift in semitones" onChange={(val) => onUpdateSettings({
										...settings,
										pitchSemitones: val
									})} />
        <div className="grid grid-cols-5 gap-1.5 pt-1">
          {[
										-4,
										-2,
										0,
										2,
										4
									].map((st) => <button key={st} type="button" onClick={() => onUpdateSettings({
											...settings,
											pitchSemitones: st
										})} className={`min-h-[34px] rounded-xl border font-mono text-xs font-medium ${settings.pitchSemitones === st ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"}`}>
            {st > 0 ? `+${st}` : st}
            {" st"}
          </button>)}
        </div>
      </div>
      <div onClick={() => onUpdateSettings({
								...settings,
								preservePitch: !settings.preservePitch
							})} className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] px-4 py-3.5">
        <div>
          <p className="text-sm font-medium text-white">Preserve original pitch on speed</p>
          <p className="mt-0.5 text-xs text-zinc-400">Keep voice & instrument pitch natural when speeding up or slowing down</p>
        </div>
        <VioletSwitch checked={settings.preservePitch} onToggle={() => onUpdateSettings({
									...settings,
									preservePitch: !settings.preservePitch
								})} label="Preserve pitch" />
      </div>
      <button type="button" onClick={() => onUpdateSettings({
								...settings,
								playbackSpeed: 1,
								pitchSemitones: 0,
								preservePitch: true
							})} className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white">
        <RotateCcw className="h-3.5 w-3.5" />
        <span>Reset Speed & Pitch</span>
      </button>
    </div>}
    {activeSubView === "equalizer" && <div className="steady-scroll flex-1 space-y-5 overflow-y-auto bg-[#000000] p-5">
      <div className="flex items-center justify-between rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <SlidersVertical className="h-4 w-4 text-violet-400" />
          <div>
            <p className="text-sm font-medium text-white">Equalizer enabled</p>
            <p className="text-xs text-zinc-400">
              {settings.equalizer.enabled ? `Preset: ${settings.equalizer.preset}` : "Bypassed (flat natural output)"}
            </p>
          </div>
        </div>
        <VioletSwitch checked={settings.equalizer.enabled} onToggle={() => onUpdateSettings({
									...settings,
									equalizerToUse: "builtin",
									equalizer: {
										...settings.equalizer,
										enabled: !settings.equalizer.enabled
									}
								})} label="Enable equalizer" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-wider text-violet-400 uppercase">Presets</p>
          <button type="button" onClick={() => onUpdateSettings({
										...settings,
										equalizer: {
											...DEFAULT_EQUALIZER_CONFIG,
											enabled: settings.equalizer.enabled
										}
									})} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-white">
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {Object.keys(EQ_PRESETS).map((presetName) => <button key={presetName} type="button" onClick={() => onUpdateSettings({
										...settings,
										equalizerToUse: "builtin",
										equalizer: {
											...settings.equalizer,
											enabled: true,
											preset: presetName,
											bandsDb: [...EQ_PRESETS[presetName]]
										}
									})} className={`min-h-[34px] truncate rounded-xl border px-1.5 text-[11px] font-medium transition-colors ${settings.equalizer.preset === presetName && settings.equalizer.enabled ? "border-violet-500/70 bg-violet-500/20 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"}`}>
            {presetName}
          </button>)}
        </div>
      </div>
      <div className="rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-200">Preamp</span>
          <span className="font-mono text-xs text-violet-400">
            {settings.equalizer.preampDb > 0 ? "+" : ""}
            {settings.equalizer.preampDb.toFixed(1)}
            {" dB"}
          </span>
        </div>
        <VioletSlider value={settings.equalizer.preampDb} min={-12} max={12} step={.5} ariaLabel="Equalizer preamp" onChange={(val) => onUpdateSettings({
									...settings,
									equalizerToUse: "builtin",
									equalizer: {
										...settings.equalizer,
										enabled: true,
										preampDb: val
									}
								})} />
      </div>
      <div className="rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] p-4">
        <p className="mb-3 text-xs font-semibold tracking-wider text-violet-400 uppercase">10-Band Frequency EQ (-12 dB to +12 dB)</p>
        <div className="space-y-2.5">
          {EQ_BAND_FREQUENCIES.map((_, idx) => {
									const val = settings.equalizer.bandsDb[idx] ?? 0;
									return <div key={EQ_BAND_LABELS[idx]} className="flex items-center gap-3">
            <span className="w-10 shrink-0 font-mono text-[11px] text-zinc-400">
              {EQ_BAND_LABELS[idx]}
            </span>
            <div className="min-w-0 flex-1">
              <VioletSlider value={val} min={-12} max={12} step={.5} ariaLabel={`${EQ_BAND_LABELS[idx]} Hz gain`} onChange={(nextVal) => {
														const nextBands = [...settings.equalizer.bandsDb];
														nextBands[idx] = nextVal;
														onUpdateSettings({
															...settings,
															equalizerToUse: "builtin",
															equalizer: {
																...settings.equalizer,
																enabled: true,
																preset: "Custom",
																bandsDb: nextBands
															}
														});
													}} />
            </div>
            <span className="w-14 shrink-0 text-right font-mono text-[11px] text-zinc-300 tabular-nums">
              {val > 0 ? "+" : ""}
              {val.toFixed(1)}
              {" dB"}
            </span>
          </div>;
								})}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-white">Bass Boost</span>
            <span className="font-mono text-xs text-violet-400">
              {settings.equalizer.bassBoost}
              %
            </span>
          </div>
          <VioletSlider value={settings.equalizer.bassBoost} min={0} max={100} step={5} ariaLabel="Bass boost" onChange={(val) => onUpdateSettings({
										...settings,
										equalizerToUse: "builtin",
										equalizer: {
											...settings.equalizer,
											enabled: true,
											bassBoost: val
										}
									})} />
        </div>
        <div className="rounded-2xl border border-zinc-800/90 bg-[#0b0b0e] p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-white">Virtualizer</span>
            <span className="font-mono text-xs text-violet-400">
              {settings.equalizer.virtualizer}
              %
            </span>
          </div>
          <VioletSlider value={settings.equalizer.virtualizer} min={0} max={100} step={5} ariaLabel="Virtualizer" onChange={(val) => onUpdateSettings({
										...settings,
										equalizerToUse: "builtin",
										equalizer: {
											...settings.equalizer,
											enabled: true,
											virtualizer: val
										}
									})} />
        </div>
      </div>
    </div>}
    {activePicker && <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4" onClick={() => setActivePicker(null)}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm space-y-2 rounded-2xl border border-zinc-800 bg-[#141418] p-4 text-zinc-100 shadow-2xl">
        <h3 className="px-1 pb-1 text-base font-semibold text-white">
          {activePicker === "focus" ? "Audio focus" : activePicker === "decoder" ? "Decoder" : activePicker === "screen-off" ? "Natural Screen-Off & Sleep" : "Equalizer to use"}
        </h3>
        {activePicker === "focus" && AUDIO_FOCUS_OPTIONS.map((opt) => <button key={opt.level} type="button" onClick={() => {
									onUpdateSettings({
										...settings,
										audioFocusLevel: opt.level
									});
									setActivePicker(null);
								}} className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${settings.audioFocusLevel === opt.level ? "border-violet-500/70 bg-violet-500/15" : "border-zinc-800/80 bg-zinc-950 hover:bg-zinc-900"}`}>
          <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${settings.audioFocusLevel === opt.level ? "border-violet-400" : "border-zinc-600"}`}>
            {settings.audioFocusLevel === opt.level && <span className="h-2 w-2 rounded-full bg-violet-400" />}
          </span>
          <div>
            <p className="text-sm font-medium text-white">
              {opt.title}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {opt.desc}
            </p>
          </div>
        </button>)}
        {activePicker === "decoder" && DECODER_OPTIONS.map((opt) => <button key={opt.id} type="button" onClick={() => {
									onUpdateSettings({
										...settings,
										decoder: opt.id
									});
									setActivePicker(null);
								}} className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${settings.decoder === opt.id ? "border-violet-500/70 bg-violet-500/15" : "border-zinc-800/80 bg-zinc-950 hover:bg-zinc-900"}`}>
          <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${settings.decoder === opt.id ? "border-violet-400" : "border-zinc-600"}`}>
            {settings.decoder === opt.id && <span className="h-2 w-2 rounded-full bg-violet-400" />}
          </span>
          <div>
            <p className="text-sm font-medium text-white">
              {opt.label}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {opt.desc}
            </p>
          </div>
        </button>)}
        {activePicker === "eq-source" && ([{
								id: "builtin" as EqualizerSource,
								label: "Fang of Justice Equalizer",
								desc: "Built-in 10-band equalizer with presets, preamp, bass boost, and virtualizer."
							}, {
								id: "system" as EqualizerSource,
								label: "System Equalizer",
								desc: "Launch device audio effects control panel (Android APK)."
							}]).map((opt) => <button key={opt.id} type="button" onClick={() => {
									onUpdateSettings({
										...settings,
										equalizerToUse: opt.id
									});
									setActivePicker(null);
								}} className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${settings.equalizerToUse === opt.id ? "border-violet-500/70 bg-violet-500/15" : "border-zinc-800/80 bg-zinc-950 hover:bg-zinc-900"}`}>
          <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${settings.equalizerToUse === opt.id ? "border-violet-400" : "border-zinc-600"}`}>
            {settings.equalizerToUse === opt.id && <span className="h-2 w-2 rounded-full bg-violet-400" />}
          </span>
          <div>
            <p className="text-sm font-medium text-white">
              {opt.label}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {opt.desc}
            </p>
          </div>
        </button>)}
        {activePicker === "screen-off" && SCREEN_OFF_OPTIONS.map((opt) => <button key={opt.id} type="button" onClick={() => {
									onUpdateSettings({
										...settings,
										screenOffBehavior: opt.id
									});
									setActivePicker(null);
								}} className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${screenOffBehavior === opt.id ? "border-violet-500/70 bg-violet-500/15" : "border-zinc-800/80 bg-zinc-950 hover:bg-zinc-900"}`}>
          <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${screenOffBehavior === opt.id ? "border-violet-400" : "border-zinc-600"}`}>
            {screenOffBehavior === opt.id && <span className="h-2 w-2 rounded-full bg-violet-400" />}
          </span>
          <div>
            <p className="text-sm font-medium text-white">
              {opt.label}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {opt.desc}
            </p>
          </div>
        </button>)}
        <button type="button" onClick={() => setActivePicker(null)} className="mt-1 min-h-[40px] w-full rounded-xl border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900">Close</button>
      </div>
    </div>}
  </div>
</div>;
};
