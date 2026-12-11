import { findActiveLyricIndex, getLyricTimingSpan, parseLyricsText } from '../lib/lyrics';
import { ArrowDownToLine, FileText, Minus, PenLine, Play, Plus, RotateCcw, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const LYRIC_OFFSETS_STORAGE_KEY = 'symphony_lyric_offsets_v1';

function loadTrackLyricOffset(trackId: string | null): number {
  if (!trackId) return 0;
  try {
    const raw = localStorage.getItem(LYRIC_OFFSETS_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[trackId];
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function saveTrackLyricOffset(trackId: string | null, offsetSec: number): void {
  if (!trackId) return;
  try {
    const raw = localStorage.getItem(LYRIC_OFFSETS_STORAGE_KEY);
    const map: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    if (Math.abs(offsetSec) < 0.01) {
      delete map[trackId];
    } else {
      map[trackId] = Math.round(offsetSec * 10) / 10;
    }
    const keys = Object.keys(map);
    if (keys.length > 200) {
      for (const k of keys.slice(0, keys.length - 200)) delete map[k];
    }
    localStorage.setItem(LYRIC_OFFSETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function formatLyricTimestamp(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

export interface LiveLyricsViewProps {
  rawLyrics: string;
  trackId: string | null;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isViewingPlayingTrack: boolean;
  playbackRate?: number;
  accentLight: string;
  accentColor: string;
  accentContrastText: string;
  textColor: string;
  mutedTextColor: string;
  subtleBorderColor: string;
  pillBgColor: string;
  variant?: 'stage' | 'overlay' | 'panel' | 'modal';
  statusMessage?: string | null;
  onSeek: (sec: number) => void;
  onStartAtTime?: (sec: number) => void;
  onRequestEdit?: () => void;
  onRequestImport?: () => void;
}

export const LiveLyricsView = ({
  rawLyrics,
  trackId,
  currentTime,
  duration,
  isPlaying,
  isViewingPlayingTrack,
  playbackRate = 1,
  accentLight,
  accentColor,
  accentContrastText,
  textColor,
  mutedTextColor,
  subtleBorderColor,
  pillBgColor,
  variant = 'panel',
  statusMessage,
  onSeek,
  onStartAtTime,
  onRequestEdit,
  onRequestImport,
}: LiveLyricsViewProps) => {
  const isOverlay = variant === 'overlay';
  const isStage = variant === 'stage';

  const parsed = useMemo(() => parseLyricsText(rawLyrics), [rawLyrics]);
  const [offsetSec, setOffsetSec] = useState(() => loadTrackLyricOffset(trackId));
  const [plainAutoScroll, setPlainAutoScroll] = useState(true);
  const [userBrowsing, setUserBrowsing] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLElement | null>>([]);
  const activeProgressBarRef = useRef<HTMLSpanElement | null>(null);
  const userBrowseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  useEffect(() => {
    setOffsetSec(loadTrackLyricOffset(trackId));
    setUserBrowsing(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [trackId]);

  const adjustOffset = useCallback(
    (delta: number) => {
      setOffsetSec((prev) => {
        const next = Math.max(-15, Math.min(15, Math.round((prev + delta) * 10) / 10));
        saveTrackLyricOffset(trackId, next);
        return next;
      });
    },
    [trackId]
  );

  const resetOffset = useCallback(() => {
    setOffsetSec(0);
    saveTrackLyricOffset(trackId, 0);
  }, [trackId]);

  const activeIndex = useMemo(() => {
    if (!isViewingPlayingTrack || !parsed.hasTimestamps || parsed.lines.length === 0) return -1;
    return findActiveLyricIndex(parsed.lines, currentTime, offsetSec);
  }, [isViewingPlayingTrack, parsed, currentTime, offsetSec]);

  const activeTimingSpan = useMemo(() => {
    if (!isViewingPlayingTrack || !parsed.hasTimestamps || activeIndex < 0) return null;
    return getLyricTimingSpan(parsed.lines, activeIndex, duration);
  }, [isViewingPlayingTrack, parsed.hasTimestamps, parsed.lines, activeIndex, duration]);

  const scrollToActiveLine = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const container = scrollContainerRef.current;
      if (!container || activeIndex < 0) return;
      const el = lineRefs.current[activeIndex];
      if (!el) return;
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const relativeTop = elRect.top - containerRect.top + container.scrollTop;
      const targetTop = Math.max(
        0,
        relativeTop - container.clientHeight * 0.4 + elRect.height / 2
      );
      container.scrollTo({ top: targetTop, behavior });
    },
    [activeIndex]
  );

  // Synced auto-scroll when active line changes
  useEffect(() => {
    if (!parsed.hasTimestamps || activeIndex < 0 || userBrowsing) return;
    scrollToActiveLine('smooth');
  }, [parsed.hasTimestamps, activeIndex, userBrowsing, scrollToActiveLine]);

  // Smooth 60fps progress bar sweep inside the active lyric line
  useEffect(() => {
    const bar = activeProgressBarRef.current;
    if (!bar || !activeTimingSpan || !isViewingPlayingTrack) return;

    const { startSec, endSec } = activeTimingSpan;
    const span = Math.max(0.4, endSec - startSec);
    const applyProgress = (posSec: number) => {
      const effective = posSec + offsetSec;
      const pct = Math.max(0, Math.min(100, ((effective - startSec) / span) * 100));
      bar.style.width = `${pct.toFixed(2)}%`;
    };

    applyProgress(currentTimeRef.current);
    if (!isPlaying) return;

    let rafId = 0;
    let lastAnchorPos = currentTimeRef.current;
    let lastAnchorNow = performance.now();

    const tick = (now: number) => {
      if (Math.abs(currentTimeRef.current - lastAnchorPos) > 0.35) {
        lastAnchorPos = currentTimeRef.current;
        lastAnchorNow = now;
      }
      const elapsedSec = ((now - lastAnchorNow) / 1000) * playbackRate;
      const estimatedPos = Math.max(currentTimeRef.current, lastAnchorPos + elapsedSec);
      applyProgress(estimatedPos);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeTimingSpan, isPlaying, isViewingPlayingTrack, offsetSec, playbackRate, currentTime]);

  // Plain-text real-time proportional or continuous auto-scroll when track plays
  useEffect(() => {
    if (
      parsed.hasTimestamps ||
      parsed.lines.length === 0 ||
      !plainAutoScroll ||
      !isViewingPlayingTrack ||
      userBrowsing
    ) {
      return;
    }

    const container = scrollContainerRef.current;
    if (!container) return;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    if (maxScroll <= 8) return;

    if (duration > 8) {
      const rawRatio = Math.max(0, Math.min(1, currentTime / duration));
      const mappedRatio = Math.max(0, Math.min(1, (rawRatio - 0.04) / 0.88));
      const targetTop = mappedRatio * maxScroll;
      if (Math.abs(container.scrollTop - targetTop) > 2) {
        container.scrollTo({
          top: targetTop,
          behavior: Math.abs(container.scrollTop - targetTop) > 45 ? 'smooth' : 'auto',
        });
      }
      return;
    }

    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      container.scrollTop = Math.min(maxScroll, container.scrollTop + 18 * playbackRate * dt);
      if (container.scrollTop < maxScroll) {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    parsed.hasTimestamps,
    parsed.lines.length,
    plainAutoScroll,
    isViewingPlayingTrack,
    userBrowsing,
    currentTime,
    duration,
    isPlaying,
    playbackRate,
  ]);

  useEffect(() => {
    return () => {
      if (userBrowseTimerRef.current) clearTimeout(userBrowseTimerRef.current);
    };
  }, []);

  const markUserBrowsing = useCallback(() => {
    setUserBrowsing(true);
    if (userBrowseTimerRef.current) clearTimeout(userBrowseTimerRef.current);
    userBrowseTimerRef.current = setTimeout(() => {
      setUserBrowsing(false);
    }, 4500);
  }, []);

  const handleResumeAutoSync = useCallback(() => {
    if (userBrowseTimerRef.current) clearTimeout(userBrowseTimerRef.current);
    setUserBrowsing(false);
    if (parsed.hasTimestamps) {
      scrollToActiveLine('smooth');
    } else if (scrollContainerRef.current && duration > 8) {
      const container = scrollContainerRef.current;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const mappedRatio = Math.max(0, Math.min(1, (currentTime / duration - 0.04) / 0.88));
      container.scrollTo({ top: mappedRatio * maxScroll, behavior: 'smooth' });
    }
  }, [parsed.hasTimestamps, scrollToActiveLine, duration, currentTime]);

  if (parsed.lines.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-5 py-8 text-center">
        <div
          className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border"
          style={{
            backgroundColor: isOverlay ? 'rgba(255,255,255,0.08)' : pillBgColor,
            borderColor: isOverlay ? 'rgba(255,255,255,0.16)' : subtleBorderColor,
          }}
        >
          <FileText
            className="h-5 w-5"
            style={{ color: isOverlay ? 'rgba(255,255,255,0.72)' : mutedTextColor }}
          />
        </div>
        <p
          className="text-sm font-semibold"
          style={{ color: isOverlay ? '#ffffff' : textColor }}
        >
          No lyrics yet for this track
        </p>
        <p
          className="mt-1 max-w-xs text-xs leading-relaxed"
          style={{ color: isOverlay ? 'rgba(255,255,255,0.72)' : mutedTextColor }}
        >
          Add plain text or a timestamped .lrc file for real-time scrolling lyrics.
        </p>
        {(onRequestEdit || onRequestImport) && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {onRequestEdit && (
              <button
                type="button"
                onClick={onRequestEdit}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-transform active:scale-95"
                style={{
                  backgroundColor: accentColor,
                  color: accentContrastText,
                }}
              >
                <PenLine className="h-3.5 w-3.5" />
                <span>Add Lyrics</span>
              </button>
            )}
            {onRequestImport && (
              <button
                type="button"
                onClick={onRequestImport}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors hover:bg-white/10"
                style={{
                  borderColor: isOverlay ? 'rgba(255,255,255,0.22)' : subtleBorderColor,
                  color: isOverlay ? '#ffffff' : textColor,
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import .lrc / .txt</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {statusMessage && (
        <p className="mb-2 shrink-0 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
          {statusMessage}
        </p>
      )}

      {/* Live Sync Control Strip */}
      <div
        className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 px-1"
        data-sheet-no-drag="true"
      >
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
            style={{
              backgroundColor: isOverlay ? 'rgba(0,0,0,0.42)' : pillBgColor,
              borderColor: isOverlay ? 'rgba(255,255,255,0.18)' : subtleBorderColor,
              color: parsed.hasTimestamps
                ? isOverlay
                  ? '#fde68a'
                  : accentLight
                : isOverlay
                  ? 'rgba(255,255,255,0.78)'
                  : mutedTextColor,
            }}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isViewingPlayingTrack && isPlaying && (parsed.hasTimestamps || plainAutoScroll)
                  ? 'animate-pulse'
                  : ''
              }`}
              style={{
                backgroundColor:
                  parsed.hasTimestamps || plainAutoScroll
                    ? isOverlay
                      ? '#fbbf24'
                      : accentLight
                    : mutedTextColor,
              }}
            />
            {parsed.hasTimestamps ? 'Synced Live' : 'Auto-Scroll'}
          </span>

          {!parsed.hasTimestamps && isViewingPlayingTrack && (
            <button
              type="button"
              onClick={() => {
                setUserBrowsing(false);
                setPlainAutoScroll((v) => !v);
              }}
              className="rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold transition-colors hover:bg-white/10"
              style={{
                borderColor: plainAutoScroll
                  ? isOverlay
                    ? 'rgba(251,191,36,0.5)'
                    : accentLight
                  : isOverlay
                    ? 'rgba(255,255,255,0.18)'
                    : subtleBorderColor,
                color: plainAutoScroll
                  ? isOverlay
                    ? '#fde68a'
                    : accentLight
                  : isOverlay
                    ? 'rgba(255,255,255,0.72)'
                    : mutedTextColor,
              }}
            >
              {plainAutoScroll ? 'Flow: On' : 'Flow: Paused'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          {parsed.hasTimestamps && (
            <div
              className="flex items-center rounded-full border p-0.5"
              style={{
                backgroundColor: isOverlay ? 'rgba(0,0,0,0.42)' : pillBgColor,
                borderColor: isOverlay ? 'rgba(255,255,255,0.18)' : subtleBorderColor,
              }}
            >
              <button
                type="button"
                onClick={() => adjustOffset(-0.5)}
                aria-label="Delay lyrics by 0.5s"
                title="Sync -0.5s"
                className="flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                style={{ color: isOverlay ? '#ffffff' : textColor }}
              >
                <Minus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={resetOffset}
                title="Reset lyric timing offset"
                className="min-w-[44px] px-1 text-center font-mono text-[10px] font-semibold tabular-nums"
                style={{
                  color:
                    Math.abs(offsetSec) > 0.01
                      ? isOverlay
                        ? '#fde68a'
                        : accentLight
                      : isOverlay
                        ? 'rgba(255,255,255,0.75)'
                        : mutedTextColor,
                }}
              >
                {offsetSec === 0 ? '0.0s' : `${offsetSec > 0 ? '+' : ''}${offsetSec.toFixed(1)}s`}
              </button>
              <button
                type="button"
                onClick={() => adjustOffset(0.5)}
                aria-label="Advance lyrics by 0.5s"
                title="Sync +0.5s"
                className="flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                style={{ color: isOverlay ? '#ffffff' : textColor }}
              >
                <Plus className="h-3 w-3" />
              </button>
              {Math.abs(offsetSec) > 0.01 && (
                <button
                  type="button"
                  onClick={resetOffset}
                  aria-label="Reset sync offset"
                  className="flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                  style={{ color: isOverlay ? '#fde68a' : accentLight }}
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          )}

          {onRequestImport && (isStage || isOverlay) && (
            <button
              type="button"
              onClick={onRequestImport}
              title="Import .lrc / .txt"
              className="flex h-7 items-center gap-1 rounded-full border px-2.5 font-mono text-[10px] font-medium transition-colors hover:bg-white/10"
              style={{
                backgroundColor: isOverlay ? 'rgba(0,0,0,0.42)' : pillBgColor,
                borderColor: isOverlay ? 'rgba(255,255,255,0.18)' : subtleBorderColor,
                color: isOverlay ? '#ffffff' : textColor,
              }}
            >
              <Upload className="h-3 w-3" />
              <span>.lrc</span>
            </button>
          )}
          {onRequestEdit && (isStage || isOverlay) && (
            <button
              type="button"
              onClick={onRequestEdit}
              title="Edit lyrics"
              className="flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors hover:bg-white/10"
              style={{
                backgroundColor: isOverlay ? 'rgba(0,0,0,0.42)' : pillBgColor,
                borderColor: isOverlay ? 'rgba(255,255,255,0.18)' : subtleBorderColor,
                color: isOverlay ? '#ffffff' : textColor,
              }}
            >
              <PenLine className="h-3 w-3" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Scrollable Lyrics Stage with Edge Fade */}
      <div
        ref={scrollContainerRef}
        onWheel={markUserBrowsing}
        onTouchStart={markUserBrowsing}
        onPointerDown={markUserBrowsing}
        data-sheet-no-drag="true"
        className="steady-scroll no-scrollbar relative min-h-0 flex-1 overflow-y-auto px-1"
        style={{
          maskImage:
            'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, black 10%, black 88%, transparent 100%)',
        }}
      >
        <div
          className={`space-y-2 ${isStage || isOverlay ? 'py-16 text-center' : 'py-10'}`}
        >
          {parsed.lines.map((line, idx) => {
            const isActive = idx === activeIndex;
            const isPast = activeIndex >= 0 && idx < activeIndex;

            if (!line.text) {
              return <div key={`lyr-gap-${idx}`} className="h-4" />;
            }

            if (line.timeSec !== null) {
              return (
                <button
                  key={`lyr-${idx}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => {
                    setUserBrowsing(false);
                    if (isViewingPlayingTrack) {
                      onSeek(line.timeSec as number);
                    } else if (onStartAtTime) {
                      onStartAtTime(line.timeSec as number);
                    }
                  }}
                  className={`group relative flex w-full flex-col overflow-hidden rounded-2xl px-3.5 py-2.5 transition-all duration-300 ${
                    isStage || isOverlay ? 'items-center text-center' : 'items-start text-left'
                  } ${
                    isActive
                      ? 'scale-[1.015] shadow-lg'
                      : 'hover:bg-white/10'
                  }`}
                  style={{
                    backgroundColor: isActive
                      ? isOverlay
                        ? 'rgba(255,255,255,0.16)'
                        : 'rgba(255,255,255,0.12)'
                      : 'transparent',
                    opacity: activeIndex < 0 ? 0.9 : isActive ? 1 : isPast ? 0.42 : 0.65,
                  }}
                >
                  <div
                    className={`flex w-full items-baseline gap-2.5 ${
                      isStage || isOverlay ? 'justify-center' : 'justify-between'
                    }`}
                  >
                    {!isStage && !isOverlay && (
                      <span
                        className="shrink-0 font-mono text-[11px] tabular-nums transition-colors"
                        style={{
                          color: isActive
                            ? isOverlay
                              ? '#fde68a'
                              : accentLight
                            : isOverlay
                              ? 'rgba(255,255,255,0.55)'
                              : mutedTextColor,
                        }}
                      >
                        {formatLyricTimestamp(line.timeSec)}
                      </span>
                    )}

                    <span
                      className={`flex-1 leading-snug transition-all duration-300 ${
                        isStage || isOverlay
                          ? isActive
                            ? 'text-xl font-bold tracking-tight sm:text-2xl'
                            : 'text-[16px] font-medium'
                          : isActive
                            ? 'text-[17px] font-bold tracking-tight'
                            : 'text-[15px] font-normal'
                      }`}
                      style={{
                        color: isOverlay ? '#ffffff' : textColor,
                        textShadow: isOverlay
                          ? isActive
                            ? '0 2px 14px rgba(0,0,0,0.85)'
                            : '0 1px 8px rgba(0,0,0,0.65)'
                          : undefined,
                      }}
                    >
                      {line.text}
                    </span>

                    {!isActive && (
                      <Play
                        className="hidden h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-70 sm:block"
                        style={{ color: isOverlay ? '#ffffff' : accentLight }}
                      />
                    )}
                  </div>

                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="mt-2 block h-[2px] w-full overflow-hidden rounded-full bg-white/15"
                    >
                      <span
                        ref={activeProgressBarRef}
                        className="block h-full rounded-full"
                        style={{
                          width: '0%',
                          backgroundColor: isOverlay ? '#fbbf24' : accentLight,
                        }}
                      />
                    </span>
                  )}
                </button>
              );
            }

            return (
              <p
                key={`lyr-plain-${idx}`}
                className={`px-3 py-1 leading-relaxed transition-opacity ${
                  isStage || isOverlay
                    ? 'text-[17px] font-medium text-white'
                    : 'text-[15px]'
                }`}
                style={{
                  color: isOverlay ? '#ffffff' : textColor,
                  textShadow: isOverlay ? '0 1px 8px rgba(0,0,0,0.75)' : undefined,
                }}
              >
                {line.text}
              </p>
            );
          })}
        </div>
      </div>

      {/* Floating Re-Sync Button when user scrolls manually */}
      {userBrowsing && isViewingPlayingTrack && (parsed.hasTimestamps || (plainAutoScroll && duration > 8)) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <button
            type="button"
            onClick={handleResumeAutoSync}
            className="pointer-events-auto flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-xl backdrop-blur-md transition-transform active:scale-95"
            style={{
              backgroundColor: accentColor,
              color: accentContrastText,
            }}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            <span>Sync to playing line</span>
          </button>
        </div>
      )}
    </div>
  );
};
