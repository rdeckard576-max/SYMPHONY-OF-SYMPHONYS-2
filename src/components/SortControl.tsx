import { DEFAULT_DIRECTION_FOR_FIELD } from "../lib/sorting";
import type { SortDirection, SortField, SortState } from "../types";
import { ArrowDownAZ, ArrowDownNarrowWide, ArrowUpAZ, ArrowUpNarrowWide, Calendar, CalendarPlus, Check, ChevronDown, Flame, FolderTree, HardDrive } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const FIELD_META: Record<SortField, { label: string; shortLabel: string; ascText: string; descText: string }> = {
	folder: {
		label: "Folder Order",
		shortLabel: "Folders",
		ascText: "Tree A → Z",
		descText: "Tree Z → A"
	},
	alpha: {
		label: "Alphabetical",
		shortLabel: "A–Z",
		ascText: "A → Z",
		descText: "Z → A"
	},
	dateAdded: {
		label: "Date Added",
		shortLabel: "Added",
		ascText: "Oldest",
		descText: "Newest"
	},
	year: {
		label: "Year",
		shortLabel: "Year",
		ascText: "Oldest",
		descText: "Newest"
	},
	size: {
		label: "Size",
		shortLabel: "Size",
		ascText: "Smallest",
		descText: "Largest"
	},
	plays: {
		label: "Plays",
		shortLabel: "Plays",
		ascText: "Lowest",
		descText: "Most"
	}
};
type SortAccent = "amber" | "sky" | "violet";

const ACCENT_STYLES: Record<SortAccent, { activeRow: string; activeIcon: string; badge: string }> = {
	amber: {
		activeRow: "bg-amber-500/15 text-amber-200",
		activeIcon: "text-amber-400",
		badge: "text-amber-300"
	},
	sky: {
		activeRow: "bg-[#5ea3ff]/15 text-[#93c5fd]",
		activeIcon: "text-[#5ea3ff]",
		badge: "text-[#5ea3ff]"
	},
	violet: {
		activeRow: "bg-violet-500/15 text-violet-200",
		activeIcon: "text-violet-400",
		badge: "text-violet-300"
	}
};
function renderFieldIcon(field: SortField, direction: SortDirection, className: string) {
	switch (field) {
		case "folder": return <FolderTree className={className} />;
		case "alpha": return direction === "asc" ? <ArrowDownAZ className={className} /> : <ArrowUpAZ className={className} />;
		case "dateAdded": return <CalendarPlus className={className} />;
		case "year": return <Calendar className={className} />;
		case "size": return <HardDrive className={className} />;
		case "plays": return <Flame className={className} />;
	}
}
export const SortControl = ({ value, onChange, options = [
	"alpha",
	"dateAdded",
	"year",
	"size"
], accent = "amber", customAccentHex, customAccentSoftBg, compact = false, align = "right" }: {
	value: SortState;
	onChange: (next: SortState) => void;
	options?: SortField[];
	accent?: SortAccent;
	customAccentHex?: string;
	customAccentSoftBg?: string;
	compact?: boolean;
	align?: "left" | "right";
}) => {
	const [open, setOpen] = useState(false);
	const containerRef = useRef<HTMLDivElement | null>(null);
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (e: globalThis.PointerEvent) => {
			if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
		};
		const onKeyDown = (e: globalThis.KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);
	const activeMeta = FIELD_META[value.field] || FIELD_META.alpha;
	const styles = ACCENT_STYLES[accent];
	const directionBadge = value.field === "alpha" ? value.direction === "asc" ? "A–Z" : "Z–A" : activeMeta.shortLabel;
	const toggleDirection = () => {
		onChange({
			field: value.field,
			direction: value.direction === "asc" ? "desc" : "asc"
		});
	};
	const selectField = (field: SortField) => {
		if (field === value.field) toggleDirection();
		else onChange({
			field,
			direction: DEFAULT_DIRECTION_FOR_FIELD[field]
		});
		setOpen(false);
	};
	return <div ref={containerRef} className="relative inline-flex items-center">
  <div className={`inline-flex items-center overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/90 ${compact ? "h-9" : "min-h-[40px]"}`}>
    <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={`Sort by ${activeMeta.label} (${value.direction === "asc" ? activeMeta.ascText : activeMeta.descText})`} title={`Sort: ${activeMeta.label} (${value.direction === "asc" ? activeMeta.ascText : activeMeta.descText})`} className={`flex h-full items-center gap-1.5 px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-900 ${compact ? "py-1" : "py-1.5"}`}>
      {renderFieldIcon(value.field, value.direction, `h-3.5 w-3.5 shrink-0 ${customAccentHex ? "" : styles.activeIcon}`)}
      <span className="whitespace-nowrap" style={customAccentHex ? { color: customAccentHex } : undefined}>
        {directionBadge}
      </span>
      <ChevronDown className="h-3 w-3 shrink-0 text-zinc-400" />
    </button>
    <span aria-hidden="true" className="h-4 w-px bg-zinc-800" />
    <button type="button" onClick={toggleDirection} aria-label={`Reverse sort direction (currently ${value.direction === "asc" ? activeMeta.ascText : activeMeta.descText})`} title={`Order: ${value.direction === "asc" ? activeMeta.ascText : activeMeta.descText} (tap to reverse)`} className="flex h-full items-center justify-center px-2 text-zinc-300 transition-colors hover:bg-zinc-900 hover:text-white">
      {value.direction === "asc" ? <ArrowUpNarrowWide className="h-3.5 w-3.5" /> : <ArrowDownNarrowWide className="h-3.5 w-3.5" />}
    </button>
  </div>
  {open && <div role="menu" aria-label="Sort options" className={`absolute top-full z-50 mt-1.5 w-56 rounded-2xl border border-zinc-800 bg-[#141418]/98 p-1.5 shadow-2xl backdrop-blur-xl ${align === "right" ? "right-0" : "left-0"}`}>
    <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">Sort By</div>
    {options.map((field) => {
				const meta = FIELD_META[field];
				const isActive = value.field === field;
				const displayDir = isActive ? value.direction : DEFAULT_DIRECTION_FOR_FIELD[field];
				const dirLabel = displayDir === "asc" ? meta.ascText : meta.descText;
				return <button key={field} type="button" role="menuitemradio" aria-checked={isActive} onClick={() => selectField(field)} className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-2.5 text-left text-xs font-medium transition-colors ${isActive ? customAccentHex ? "" : styles.activeRow : "text-zinc-200 hover:bg-zinc-800/80"}`} style={isActive && customAccentHex ? {
						backgroundColor: customAccentSoftBg || "rgba(255,255,255,0.12)",
						color: customAccentHex
					} : undefined}>
      <span className="flex items-center gap-2.5">
        {renderFieldIcon(field, displayDir, `h-4 w-4 shrink-0 ${isActive ? customAccentHex ? "" : styles.activeIcon : "text-zinc-400"}`)}
        <span>
          {meta.label}
        </span>
      </span>
      <span className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
        <span className={isActive && !customAccentHex ? styles.badge : ""} style={isActive && customAccentHex ? { color: customAccentHex } : undefined}>
          {dirLabel}
        </span>
        {isActive && <Check className={`h-3.5 w-3.5 ${customAccentHex ? "" : styles.activeIcon}`} style={customAccentHex ? { color: customAccentHex } : undefined} />}
      </span>
    </button>;
			})}
  </div>}
</div>;
};
