import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

/**
* Steady horizontal scrubber using pointer capture + touch-action: none.
* Prevents vertical page jitter/scrolling when dragging on mobile touch screens.
*/
export const SteadyScrubber = ({ value, min = 0, max, step = .01, onChange, onCommit, accentColor = "#8b5cf6", trackClassName = "bg-zinc-800", trackStyle, thumbBorderColor = "#ffffff", ariaLabel }: {
	value: number;
	min?: number;
	max: number;
	step?: number;
	onChange: (value: number) => void;
	onCommit?: (value: number) => void;
	accentColor?: string;
	trackClassName?: string;
	trackStyle?: CSSProperties;
	thumbBorderColor?: string;
	ariaLabel: string;
}) => {
	const trackRef = useRef<HTMLDivElement | null>(null);
	const [dragging, setDragging] = useState(false);
	const safeMax = max > min ? max : min + 1;
	const clamped = Math.min(safeMax, Math.max(min, value));
	const pct = (clamped - min) / (safeMax - min) * 100;
	const computeValueFromClientX = (clientX: number) => {
		const el = trackRef.current;
		if (!el) return clamped;
		const rect = el.getBoundingClientRect();
		if (rect.width <= 0) return clamped;
		const raw = min + Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * (safeMax - min);
		const snapped = Math.round(raw / step) * step;
		return Math.min(safeMax, Math.max(min, Number(snapped.toFixed(4))));
	};
	const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
		e.preventDefault();
		e.stopPropagation();
		e.currentTarget.setPointerCapture(e.pointerId);
		setDragging(true);
		onChange(computeValueFromClientX(e.clientX));
	};
	const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
		if (!dragging) return;
		e.preventDefault();
		e.stopPropagation();
		onChange(computeValueFromClientX(e.clientX));
	};
	const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
		if (!dragging) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
		setDragging(false);
		const next = computeValueFromClientX(e.clientX);
		onChange(next);
		onCommit?.(next);
	};
	const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
		const delta = (safeMax - min) / 20;
		if (e.key === "ArrowRight" || e.key === "ArrowUp") {
			e.preventDefault();
			const next = Math.min(safeMax, clamped + delta);
			onChange(next);
			onCommit === null || onCommit === undefined || onCommit(next);
		} else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
			e.preventDefault();
			const next = Math.max(min, clamped - delta);
			onChange(next);
			onCommit === null || onCommit === undefined || onCommit(next);
		}
	};
	return <div ref={trackRef} role="slider" tabIndex={0} aria-label={ariaLabel} aria-valuemin={min} aria-valuemax={safeMax} aria-valuenow={clamped} onTouchStart={(e) => e.stopPropagation()} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} onKeyDown={handleKeyDown} className="steady-drag relative flex h-11 w-full cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md">
  <div className={`relative h-1.5 w-full overflow-hidden rounded-full ${trackClassName}`} style={trackStyle}>
    <div className="h-full rounded-full" style={{
					width: `${pct}%`,
					backgroundColor: accentColor
				}} />
  </div>
  <div className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-md will-change-transform" style={{
				left: `${pct}%`,
				backgroundColor: accentColor,
				borderColor: thumbBorderColor,
				transform: dragging ? "translate(-50%, -50%) scale(1.15)" : "translate(-50%, -50%) scale(1)"
			}} />
</div>;
};
