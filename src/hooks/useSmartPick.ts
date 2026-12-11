import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface DragState {
  anchorIdx: number;
  op: 'select' | 'deselect';
  baseSet: Set<string>;
  scrollEl: HTMLElement | null;
  lastX: number;
  lastY: number;
}

export function useSmartPick({
  orderedIds,
  scopeKey,
}: {
  orderedIds: string[];
  scopeKey: string;
}) {
  const [pickMode, setPickMode] = useState(false);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [isDraggingPick, setIsDraggingPick] = useState(false);

  const orderedIdsRef = useRef(orderedIds);
  orderedIdsRef.current = orderedIds;

  const pickedSet = useMemo(() => new Set(pickedIds), [pickedIds]);
  const pickedSetRef = useRef(pickedSet);
  pickedSetRef.current = pickedSet;

  const isDraggingPickRef = useRef(false);
  const dragStateRef = useRef<DragState | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{
    id: string;
    x: number;
    y: number;
    targetEl: HTMLElement;
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const autoScrollRafRef = useRef<number | null>(null);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearLongPress();
    stopAutoScroll();
    isDraggingPickRef.current = false;
    dragStateRef.current = null;
    setIsDraggingPick(false);
  }, [scopeKey, clearLongPress, stopAutoScroll]);

  const findScrollableParent = (el: HTMLElement | null): HTMLElement | null => {
    let cur = el;
    while (cur && cur !== document.body) {
      const style = window.getComputedStyle(cur);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        cur.scrollHeight > cur.clientHeight + 4
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const applyRangeAtIndex = useCallback((hitIdx: number) => {
    const drag = dragStateRef.current;
    const ids = orderedIdsRef.current;
    if (!drag || hitIdx < 0 || hitIdx >= ids.length) return;
    const lo = Math.min(drag.anchorIdx, hitIdx);
    const hi = Math.max(drag.anchorIdx, hitIdx);
    const next = new Set(drag.baseSet);
    for (let i = lo; i <= hi; i += 1) {
      const id = ids[i];
      if (!id) continue;
      if (drag.op === 'select') next.add(id);
      else next.delete(id);
    }
    setPickedIds(Array.from(next));
  }, []);

  const hitTestPickIndex = useCallback((clientX: number, clientY: number): number => {
    const ids = orderedIdsRef.current;
    if (ids.length === 0) return -1;
    const el = document.elementFromPoint(clientX, clientY);
    const rowEl = el?.closest('[data-pick-id]');
    if (rowEl) {
      const id = rowEl.getAttribute('data-pick-id');
      if (id) {
        const idx = ids.indexOf(id);
        if (idx >= 0) return idx;
      }
    }
    const allRowEls = document.querySelectorAll('[data-pick-id]');
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < allRowEls.length; i += 1) {
      const candidate = allRowEls[i];
      const rect = candidate.getBoundingClientRect();
      if (rect.height <= 0) continue;
      const dist =
        clientY < rect.top
          ? rect.top - clientY
          : clientY > rect.bottom
          ? clientY - rect.bottom
          : 0;
      if (dist < bestDist) {
        const id = candidate.getAttribute('data-pick-id');
        const idx = id ? ids.indexOf(id) : -1;
        if (idx >= 0) {
          bestDist = dist;
          bestIdx = idx;
        }
      }
    }
    return bestDist <= 72 ? bestIdx : -1;
  }, []);

  const startAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null) return;
    const step = () => {
      const drag = dragStateRef.current;
      if (!isDraggingPickRef.current || !drag?.scrollEl) {
        autoScrollRafRef.current = null;
        return;
      }
      const rect = drag.scrollEl.getBoundingClientRect();
      const topThreshold = rect.top + 56;
      const bottomThreshold = rect.bottom - 68;
      let delta = 0;
      if (drag.lastY < topThreshold) {
        const strength = Math.min(1, (topThreshold - drag.lastY) / 56);
        delta = -Math.round(4 + strength * 11);
      } else if (drag.lastY > bottomThreshold) {
        const strength = Math.min(1, (drag.lastY - bottomThreshold) / 68);
        delta = Math.round(4 + strength * 11);
      }
      if (delta !== 0) {
        const before = drag.scrollEl.scrollTop;
        drag.scrollEl.scrollTop = before + delta;
        if (drag.scrollEl.scrollTop !== before) {
          const hitIdx = hitTestPickIndex(drag.lastX, drag.lastY);
          if (hitIdx >= 0) applyRangeAtIndex(hitIdx);
        }
      }
      autoScrollRafRef.current = requestAnimationFrame(step);
    };
    autoScrollRafRef.current = requestAnimationFrame(step);
  }, [applyRangeAtIndex, hitTestPickIndex]);

  const beginDragAtId = useCallback(
    (id: string, clientX: number, clientY: number, sourceEl: HTMLElement | null) => {
      const anchorIdx = orderedIdsRef.current.indexOf(id);
      if (anchorIdx < 0) return;
      const baseSet = new Set(pickedSetRef.current);
      const op: 'select' | 'deselect' = baseSet.has(id) ? 'deselect' : 'select';
      const scrollEl = findScrollableParent(sourceEl);
      dragStateRef.current = {
        anchorIdx,
        op,
        baseSet,
        scrollEl,
        lastX: clientX,
        lastY: clientY,
      };
      isDraggingPickRef.current = true;
      suppressNextClickRef.current = true;
      setPickMode(true);
      setIsDraggingPick(true);
      applyRangeAtIndex(anchorIdx);
      startAutoScrollLoop();
    },
    [applyRangeAtIndex, startAutoScrollLoop]
  );

  const endDrag = useCallback(() => {
    clearLongPress();
    stopAutoScroll();
    if (isDraggingPickRef.current) {
      isDraggingPickRef.current = false;
      dragStateRef.current = null;
      setIsDraggingPick(false);
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 220);
    }
  }, [clearLongPress, stopAutoScroll]);

  useEffect(() => {
    const onTouchMove = (e: TouchEvent) => {
      if (longPressStartRef.current && e.touches.length === 1 && !isDraggingPickRef.current) {
        const t = e.touches[0];
        const dx = Math.abs(t.clientX - longPressStartRef.current.x);
        const dy = Math.abs(t.clientY - longPressStartRef.current.y);
        if (dx > 8 || dy > 8) clearLongPress();
      }
      if (!isDraggingPickRef.current || e.touches.length === 0) return;
      if (e.cancelable) e.preventDefault();
      const t = e.touches[0];
      if (dragStateRef.current) {
        dragStateRef.current.lastX = t.clientX;
        dragStateRef.current.lastY = t.clientY;
      }
      const hitIdx = hitTestPickIndex(t.clientX, t.clientY);
      if (hitIdx >= 0) applyRangeAtIndex(hitIdx);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (longPressStartRef.current && !isDraggingPickRef.current) {
        const dx = Math.abs(e.clientX - longPressStartRef.current.x);
        const dy = Math.abs(e.clientY - longPressStartRef.current.y);
        if (dx > 8 || dy > 8) clearLongPress();
      }
      if (!isDraggingPickRef.current) return;
      if (dragStateRef.current) {
        dragStateRef.current.lastX = e.clientX;
        dragStateRef.current.lastY = e.clientY;
      }
      const hitIdx = hitTestPickIndex(e.clientX, e.clientY);
      if (hitIdx >= 0) applyRangeAtIndex(hitIdx);
    };

    const onEnd = () => endDrag();

    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    window.addEventListener('mouseup', onEnd);
    return () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
      window.removeEventListener('mouseup', onEnd);
    };
  }, [applyRangeAtIndex, clearLongPress, endDrag, hitTestPickIndex]);

  const togglePicked = useCallback((id: string) => {
    setPickedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  return {
    pickMode,
    pickedIds,
    pickedSet,
    isDraggingPick,
    isDraggingPickRef,
    suppressNextClickRef,
    togglePickMode: useCallback(() => {
      setPickMode((prev) => {
        const next = !prev;
        if (!next) setPickedIds([]);
        return next;
      });
    }, []),
    exitPickMode: useCallback(() => {
      clearLongPress();
      stopAutoScroll();
      isDraggingPickRef.current = false;
      dragStateRef.current = null;
      setIsDraggingPick(false);
      setPickMode(false);
      setPickedIds([]);
    }, [clearLongPress, stopAutoScroll]),
    togglePicked,
    selectAllVisible: useCallback(() => {
      setPickMode(true);
      setPickedIds((prev) => {
        const next = new Set(prev);
        for (const id of orderedIdsRef.current) next.add(id);
        return Array.from(next);
      });
    }, []),
    deselectAll: useCallback(() => {
      setPickedIds([]);
    }, []),
    handleRailTouchStart: useCallback(
      (id: string, e: React.TouchEvent<HTMLElement>) => {
        if (e.touches.length !== 1) return;
        e.stopPropagation();
        const t = e.touches[0];
        beginDragAtId(id, t.clientX, t.clientY, e.currentTarget);
      },
      [beginDragAtId]
    ),
    handleRailMouseDown: useCallback(
      (id: string, e: React.MouseEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        beginDragAtId(id, e.clientX, e.clientY, e.currentTarget);
      },
      [beginDragAtId]
    ),
    handleRowTouchStart: useCallback(
      (id: string, e: React.TouchEvent<HTMLElement>) => {
        if (e.touches.length !== 1) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-pick-rail="true"], button[data-no-longpress="true"]')) return;
        const t = e.touches[0];
        const currentEl = e.currentTarget;
        clearLongPress();
        longPressStartRef.current = {
          id,
          x: t.clientX,
          y: t.clientY,
          targetEl: currentEl,
        };
        longPressTimerRef.current = window.setTimeout(() => {
          const pending = longPressStartRef.current;
          if (!pending || pending.id !== id) return;
          longPressTimerRef.current = null;
          longPressStartRef.current = null;
          try {
            navigator.vibrate?.(18);
          } catch {
            // Ignore vibration error
          }
          beginDragAtId(id, pending.x, pending.y, pending.targetEl);
        }, 300);
      },
      [beginDragAtId, clearLongPress]
    ),
    handleRowTouchEnd: useCallback(() => {
      clearLongPress();
    }, [clearLongPress]),
    setPickedIds,
  };
}
