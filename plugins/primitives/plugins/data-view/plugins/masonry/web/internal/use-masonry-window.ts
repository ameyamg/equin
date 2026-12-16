import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { findScrollParent } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { usePageStylesApplied } from "@plugins/primitives/plugins/dom/plugins/page-styles/web";
import { useEventCallback } from "@plugins/primitives/plugins/latest-ref/web";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { commitInPhase } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { masonryWindow, type MasonryLayout } from "../../core";

/** The tiles a band draws: a range `[start, end)` of `layout.byTop`. */
export interface TileRange {
  start: number;
  end: number;
}

/** A band's window, and how to cut it again now. */
export interface MasonryWindow {
  range: TileRange;
  /**
   * Cut the window for the scroller's offset now. The scroll owner calls it
   * (through the band's region) right after its own write, in its
   * after-layout pass: committed there (`commitInPhase`), the tiles the new
   * offset shows are drawn before paint — at the scroll event's frame
   * instead, a write past the overscan would paint a blank band first.
   */
  redraw(): void;
}

/** Drawn ahead of the screen on either side, in screens: one. A new window
 *  is cut only once the screen ± half of it leaves the drawn one (or the
 *  drawn one reaches past the overscan by more than that half), so a scroll
 *  re-renders the band once every half screen, never per frame. */
const OVERSCAN_SCREENS = 1;
const KEEP_SCREENS = 0.5;

/** Before the scroller is known, a windowed band draws this many tiles: what
 *  the first screen holds at most, never the whole band. */
const FIRST_WINDOW = 60;

/**
 * The window of a masonry band: the tiles within a screen of its scroller's
 * visible box. The band's place in its scroller is read on each scroll frame
 * (one rect read, no write), so content moving above the band (another
 * section, a placeholder) is followed with no wiring. `enabled: false` draws
 * every tile (a band under the windowing threshold).
 */
export function useMasonryWindow(
  bandRef: RefObject<HTMLElement | null>,
  layout: MasonryLayout,
  enabled: boolean,
): MasonryWindow {
  const n = layout.top.length;
  const [range, setRange] = useState<TileRange>(() => ({
    start: 0,
    end: Math.min(n, FIRST_WINDOW),
  }));
  const styled = usePageStylesApplied();

  const measure = useEventCallback((): void => {
    const band = bandRef.current;
    if (!band || !styled) return;
    const scroller = findScrollParent(band);
    const view = viewportOf(scroller);
    const from = view.top - band.getBoundingClientRect().top;
    const to = from + view.height;
    const keep = masonryWindow(
      layout,
      from - view.height * KEEP_SCREENS,
      to + view.height * KEEP_SCREENS,
    );
    // The most a kept window may hold: the overscan plus the hysteresis, so
    // a window cut larger (a zoom in, a scroller that grew then shrank) is
    // cut back instead of kept.
    const most = masonryWindow(
      layout,
      from - view.height * (OVERSCAN_SCREENS + KEEP_SCREENS),
      to + view.height * (OVERSCAN_SCREENS + KEEP_SCREENS),
    );
    setRange((cur) => {
      const clamped = cur.end > n || cur.start > n;
      if (
        !clamped &&
        cur.start <= keep.start &&
        cur.end >= keep.end &&
        cur.start >= most.start &&
        cur.end <= most.end
      )
        return cur;
      const next = masonryWindow(
        layout,
        from - view.height * OVERSCAN_SCREENS,
        to + view.height * OVERSCAN_SCREENS,
      );
      return next.start === cur.start && next.end === cur.end ? cur : next;
    });
  });

  // A new layout (zoom, width, rows) is a new window, before paint.
  useLayoutEffect(() => {
    if (enabled) measure();
  }, [enabled, layout, measure]);

  useEffect(() => {
    const band = bandRef.current;
    if (!enabled || !band || !styled) return;
    const scroller = findScrollParent(band);
    const target: HTMLElement | Window = isDocumentScroller(scroller)
      ? window
      : scroller;
    let frame = 0;
    const onScroll = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      target.removeEventListener("scroll", onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [bandRef, enabled, styled, measure]);

  // The scroller's own height decides the window too (a pane resized).
  useResizeObserver(
    () => {
      const band = bandRef.current;
      return enabled && band && styled ? findScrollParent(band) : null;
    },
    () => measure(),
    { deps: [enabled, styled] },
  );

  const redraw = useEventCallback((): void => {
    if (enabled) commitInPhase(measure);
  });
  if (!enabled) return { range: { start: 0, end: n }, redraw };
  return {
    range: { start: Math.min(range.start, n), end: Math.min(range.end, n) },
    redraw,
  };
}

function isDocumentScroller(el: HTMLElement): boolean {
  return el === document.scrollingElement || el === document.documentElement;
}

/** The scroller's visible box on screen: its top edge and height. */
function viewportOf(scroller: HTMLElement): { top: number; height: number } {
  if (isDocumentScroller(scroller))
    return { top: 0, height: window.innerHeight };
  const rect = scroller.getBoundingClientRect();
  return { top: rect.top + scroller.clientTop, height: scroller.clientHeight };
}
