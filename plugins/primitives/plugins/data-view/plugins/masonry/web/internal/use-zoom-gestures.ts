import { useEffect, useRef, type RefObject } from "react";
import {
  useEventCallback,
  useLatestRef,
} from "@plugins/primitives/plugins/latest-ref/web";
import { actOn } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";

/** A ⌘-scroll / trackpad pinch step: the zoom is multiplied by
 *  `exp(-deltaY × this)` (the image viewer's grid rate). */
const WHEEL_RATE = 0.01;

/** A gesture's anchor this old is no longer the gesture's (a zoom after it
 *  is someone else's: the slider's). */
const GESTURE_TTL_MS = 300;

/**
 * Whether a zoom gesture handed its own tile to the scroll owner a moment
 * ago (`actOn`), shared by the gesture and the view: a zoom arriving from
 * elsewhere (the slider) then leaves that tile alone instead of handing over
 * the top one. A mutable holder, not React state: read and written only in
 * event handlers. Which tile, and where it was, is the owner's to keep.
 */
export interface GestureMark {
  /** The gesture handed a tile to the owner now. */
  mark(): void;
  /** A gesture marked within the last `GESTURE_TTL_MS`. */
  recent(): boolean;
  /** A gesture still moving: its mark stays recent (when it made one). */
  refresh(): void;
}

export function createGestureMark(): GestureMark {
  let at: number | null = null;
  return {
    mark() {
      at = performance.now();
    },
    recent() {
      if (at !== null && performance.now() - at > GESTURE_TTL_MS) at = null;
      return at !== null;
    },
    refresh() {
      if (at !== null) at = performance.now();
    },
  };
}

/**
 * Zoom by gesture over `rootRef`: ⌘/Ctrl-scroll and a trackpad pinch (which
 * the browser delivers as a Ctrl-wheel) multiply the zoom per frame; a
 * two-finger touch pinch scales it from where it started. A plain scroll is
 * left to scroll. Before each step the tile under the pointer (or the
 * fingers' midpoint) is handed to the scroll owner (`actOn`), which keeps
 * it in place on screen while the columns change around it.
 *
 * Registered non-passive: a ⌘-scroll or pinch zooms the tiles, never the page.
 */
export function useZoomGestures(
  rootRef: RefObject<HTMLElement | null>,
  zoom: number,
  setZoom: (zoom: number) => void,
  gesture: GestureMark,
): void {
  const current = useLatestRef(zoom);
  const pending = useRef<{ factor: number; frame: number } | null>(null);
  const exact = useRef(zoom);

  const anchorAt = useEventCallback((target: EventTarget | null): void => {
    const el =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-row-key]")
        : null;
    if (!el) return;
    gesture.mark();
    actOn(el);
  });

  const onWheel = useEventCallback((e: WheelEvent): void => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    anchorAt(e.target);
    const factor = wheelFactor(e);
    if (pending.current) {
      pending.current.factor *= factor;
      return;
    }
    pending.current = {
      factor,
      frame: requestAnimationFrame(() => {
        const p = pending.current;
        pending.current = null;
        if (!p) return;
        // Steps smaller than the whole px the zoom is kept in add up here,
        // so a slow pinch still moves it; a zoom set elsewhere resets them.
        const base =
          Math.round(exact.current) === current.current
            ? exact.current
            : current.current;
        exact.current = base * p.factor;
        setZoom(exact.current);
      }),
    };
  });

  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const onTouchStart = useEventCallback((e: TouchEvent): void => {
    if (e.touches.length !== 2) {
      pinch.current = null;
      return;
    }
    const [a, b] = [e.touches[0]!, e.touches[1]!];
    pinch.current = {
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      zoom: current.current,
    };
    anchorAt(
      document.elementFromPoint(
        (a.clientX + b.clientX) / 2,
        (a.clientY + b.clientY) / 2,
      ),
    );
  });
  const onTouchMove = useEventCallback((e: TouchEvent): void => {
    const p = pinch.current;
    if (!p || e.touches.length !== 2 || p.distance === 0) return;
    // Two fingers are ours: no page zoom, no scroll.
    e.preventDefault();
    const [a, b] = [e.touches[0]!, e.touches[1]!];
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    gesture.refresh();
    setZoom(p.zoom * (d / p.distance));
  });
  const onTouchEnd = useEventCallback((e: TouchEvent): void => {
    if (e.touches.length < 2) pinch.current = null;
  });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      if (pending.current) cancelAnimationFrame(pending.current.frame);
      pending.current = null;
    };
  }, [rootRef, onWheel, onTouchStart, onTouchMove, onTouchEnd]);
}

/** Px per wheel "line" (`deltaMode` 1, Firefox's mouse wheel). */
const LINE_PX = 16;
/** One event moves the zoom by at most this many px of wheel: a pinch sends
 *  a few px per event, a mouse notch ~100 — unbounded, one notch would jump
 *  230 → 85 px past the dense stage. */
const MAX_WHEEL_PX = 30;

/** The zoom multiplier one ⌘/ctrl-wheel event asks for. */
function wheelFactor(e: WheelEvent): number {
  const px =
    e.deltaMode === 1
      ? e.deltaY * LINE_PX
      : e.deltaMode === 2
        ? e.deltaY * window.innerHeight
        : e.deltaY;
  const bounded = Math.max(-MAX_WHEEL_PX, Math.min(MAX_WHEEL_PX, px));
  return Math.exp(-bounded * WHEEL_RATE);
}
