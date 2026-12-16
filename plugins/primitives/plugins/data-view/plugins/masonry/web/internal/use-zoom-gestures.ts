import { useEffect, useRef, type RefObject } from "react";
import {
  useEventCallback,
  useLatestRef,
} from "@plugins/primitives/plugins/latest-ref/web";
import {
  findScrollParent,
  scrollOwnerOf,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { isScrollOwned } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/owned-mark/core";

/** A ⌘-scroll / trackpad pinch step: the zoom is multiplied by
 *  `exp(-deltaY × this)` (the image viewer's grid rate). */
const WHEEL_RATE = 0.01;

/** A tile kept where it is on screen across a zoom: its row key and the
 *  client y its top was at, and when that was taken. */
export interface ZoomAnchor {
  key: string;
  clientTop: number;
  at: number;
}

/** An anchor this old is no longer the gesture's (a layout change after it
 *  is someone else's). */
const ANCHOR_TTL_MS = 300;

/**
 * The tile a zoom keeps in place, shared by the gesture that sets it and the
 * bands that honour it after the re-layout. A mutable holder, not React
 * state: it is read and written only in event handlers and layout effects.
 */
export interface AnchorKeeper {
  /** Record `anchor` as the zoom's (overwrites). */
  set(anchor: ZoomAnchor): void;
  /** The anchor, while it is fresh; a stale one is dropped and `null`. */
  fresh(): ZoomAnchor | null;
  /** A gesture still moving: its anchor stays fresh. */
  touch(): void;
}

export function createAnchorKeeper(): AnchorKeeper {
  let held: ZoomAnchor | null = null;
  return {
    set(anchor) {
      held = anchor;
    },
    fresh() {
      if (held && performance.now() - held.at > ANCHOR_TTL_MS) held = null;
      return held;
    },
    touch() {
      if (held) held = { ...held, at: performance.now() };
    },
  };
}

/**
 * Zoom by gesture over `rootRef`: ⌘/Ctrl-scroll and a trackpad pinch (which
 * the browser delivers as a Ctrl-wheel) multiply the zoom per frame; a
 * two-finger touch pinch scales it from where it started. A plain scroll is
 * left to scroll. Before each step the tile under the pointer (or the
 * fingers' midpoint) is recorded as the anchor, so the view keeps it in
 * place on screen while the columns change around it.
 *
 * Registered non-passive: a ⌘-scroll or pinch zooms the tiles, never the page.
 */
export function useZoomGestures(
  rootRef: RefObject<HTMLElement | null>,
  zoom: number,
  setZoom: (zoom: number) => void,
  anchor: AnchorKeeper,
): void {
  const current = useLatestRef(zoom);
  const pending = useRef<{ factor: number; frame: number } | null>(null);
  const exact = useRef(zoom);

  const anchorAt = useEventCallback((target: EventTarget | null): void => {
    const el =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-row-key]")
        : null;
    const key = el?.getAttribute("data-row-key");
    if (!el || !key) return;
    anchor.set({
      key,
      clientTop: el.getBoundingClientRect().top,
      at: performance.now(),
    });
    keepWithOwner(el);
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
    anchor.touch();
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

/**
 * On a scroller the scroll owner owns, the tile a zoom keeps is the owner's
 * to keep: the reader acts on it by a gesture that is no press (`actOn`),
 * and it stays where it is on screen — drawn or not after the re-layout (the
 * band is the owner's region). Unowned, the band keeps it itself
 * (`keepAnchor`, from the anchor recorded here).
 */
export function keepWithOwner(tile: HTMLElement): void {
  if (isScrollOwned(findScrollParent(tile))) scrollOwnerOf(tile).actOn(tile);
}
