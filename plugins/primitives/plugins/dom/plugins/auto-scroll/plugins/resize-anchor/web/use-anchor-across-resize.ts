import { useEffect, useRef } from "react";
import {
  createReaderWindow,
  listenForReaderInput,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/reader-input/web";
import { isScrollOwned } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/owned-mark/core";
import { watchMutations } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  layoutWidthPx,
  useResizeObserver,
} from "@plugins/primitives/plugins/dom/plugins/element-size/web";

/** What a scroller's reader was looking at: an element and its distance below
 *  the scroller's top edge. */
interface Anchor {
  el: Element;
  offset: number;
}

interface State {
  /** The width `box` settled at; -1 until the observer's first delivery. */
  width: number;
  anchors: Map<HTMLElement, Anchor>;
  /** Per scroller, the offset as this hook left it at a width change: the
   *  scroll event that offset fires (its own write, or the browser clamping
   *  the offset as the content shrank) is not the reader's. */
  settled: Map<HTMLElement, number>;
  /** A press in `box` is held: everything it scrolls is the reader's. */
  pressed: boolean;
}

/** The step of the hit tests down a scroller's view, from its top edge, until
 *  one lands in an anchor: section headings and the gaps between sections
 *  hold none, and a few of them can stand above the first row. Below a row's
 *  height, so no row is stepped over. */
const ANCHOR_PROBE_STEP_PX = 8;

/**
 * Keeps each scroller inside `box` on what its reader saw when `box` changes
 * width — a sidebar resting as its icon rail, peeking open, or back to full —
 * rather than on its scroll offset in pixels.
 *
 * Why it is needed: a width change re-lays out everything above the reader
 * (a section heading becomes a hairline in the rail, rows re-wrap), so the
 * same `scrollTop` lands on other content: a sidebar scrolled to its Queue
 * section showed, collapsed, the middle of that section. The browser's own
 * scroll anchoring does not act here by design — a size change on an
 * ancestor of the anchor suppresses it.
 *
 * How: the first `anchorAttr` element the reader sees at each scroller's top
 * edge — the element itself, which the width change re-styles and never
 * re-creates — and its distance below that edge are taken on every reader
 * scroll and after every DOM change inside `box` (rows inserted above the
 * reader move it without a scroll), while the width is settled. When the
 * width changes (observed before paint), each scroller is scrolled by however
 * far its element moved, so no frame shows the jump. A scroller at its top
 * stays at its top. An element not drawn in the new form (no box) leaves its
 * scroller alone; it is kept, so the way back still finds it.
 */
export function useAnchorAcrossResize(
  box: HTMLElement | null,
  anchorAttr: string,
): void {
  const state = useRef<State>({
    width: -1,
    anchors: new Map(),
    settled: new Map(),
    pressed: false,
  });

  useEffect(() => {
    if (box === null) return;
    const s = state.current;
    s.anchors.clear();
    s.settled.clear();
    // A scroll inside the reader window (`reader-input`'s rule: from input
    // until a rendering update READER_SETTLE_MS later), or under a held
    // press, is the reader's even while the width is still moving (the
    // sidebar's width transition). Armed by input only, never by a scroll:
    // this hook's own writes during a width change would keep it open.
    const reader = createReaderWindow();
    const stopInput = listenForReaderInput(box, (input) => {
      if (input === "edit") return; // not a scroll
      s.pressed = input === "press" || (s.pressed && input !== "release");
      reader.arm();
    });
    const onScroll = (event: Event): void => {
      const scroller = event.target;
      if (!(scroller instanceof HTMLElement) || !box.contains(scroller)) return;
      const settled = s.settled.get(scroller);
      s.settled.delete(scroller);
      const readers = s.pressed || reader.open;
      if (!readers) {
        if (settled === scroller.scrollTop) return;
        // Not at the width the anchors were taken at: the change is being
        // delivered, and the anchor from before it is the one to keep.
        if (layoutWidthPx(box) !== s.width) return;
      }
      captureAnchor(s.anchors, scroller, anchorAttr);
    };
    // Content moved under a reader who did not scroll (rows inserted above):
    // the anchor's offset is refreshed. The same element while it is still on
    // screen — probing anew would pick whatever is first in THIS form (the
    // rail shows more rows above it), and the way back would drift.
    const recapture = (): void => {
      if (s.width < 0 || layoutWidthPx(box) !== s.width) return;
      for (const [scroller, anchor] of [...s.anchors]) {
        if (!box.contains(scroller)) {
          s.anchors.delete(scroller);
          continue;
        }
        const view = scroller.getBoundingClientRect();
        const rect = anchor.el.getBoundingClientRect();
        if (
          anchor.el.isConnected &&
          rect.height > 0 &&
          rect.bottom > view.top &&
          rect.top < view.bottom
        )
          anchor.offset = rect.top - view.top;
        else captureAnchor(s.anchors, scroller, anchorAttr);
      }
    };
    const stopWatching = watchMutations(
      box,
      { childList: true, subtree: true },
      () => {
        if (s.anchors.size > 0) recapture();
      },
    );
    const options = { capture: true, passive: true } as const;
    box.addEventListener("scroll", onScroll, options);
    return () => {
      stopWatching();
      stopInput();
      reader.reset();
      box.removeEventListener("scroll", onScroll, options);
    };
  }, [box, anchorAttr]);

  useResizeObserver(
    () => box,
    () => {
      if (box === null) return;
      const s = state.current;
      const width = layoutWidthPx(box);
      if (s.width < 0) s.width = width;
      if (width === s.width) return;
      s.width = width;
      const moves: Array<[HTMLElement, number]> = [];
      for (const [scroller, anchor] of s.anchors) {
        if (!box.contains(scroller) || !anchor.el.isConnected) {
          s.anchors.delete(scroller);
          continue;
        }
        // An owned scroller keeps its anchor across a width change itself
        // (its owner observes the scroller's size): one writer per scroller.
        if (isScrollOwned(scroller)) continue;
        const rect = anchor.el.getBoundingClientRect();
        const moved =
          rect.height === 0
            ? 0
            : rect.top - scroller.getBoundingClientRect().top - anchor.offset;
        moves.push([scroller, moved]);
      }
      if (moves.length === 0) return;
      return () => {
        for (const [scroller, moved] of moves) {
          if (moved !== 0) scroller.scrollTop += moved;
          s.settled.set(scroller, scroller.scrollTop);
        }
      };
    },
    { beforePaint: true, deps: [box] },
  );
}

/**
 * The first `anchorAttr` element the reader sees from `scroller`'s top edge
 * down: a few hit tests, never a walk of the list. A point covered by a
 * pinned box (a sticky header row) is skipped — the row under it is hidden —
 * and so is an element with no box of its own (a `display: contents` cell,
 * whose rect says nothing about where it is).
 */
function captureAnchor(
  anchors: Map<HTMLElement, Anchor>,
  scroller: HTMLElement,
  anchorAttr: string,
): void {
  if (scroller.scrollTop <= 0) {
    anchors.delete(scroller);
    return;
  }
  const view = scroller.getBoundingClientRect();
  const x = view.left + view.width / 2;
  for (let dy = 1; dy < view.height; dy += ANCHOR_PROBE_STEP_PX) {
    const hit = document.elementFromPoint(x, view.top + dy);
    if (hit === null || !scroller.contains(hit) || isPinned(hit, scroller))
      continue;
    const el = hit.closest(`[${anchorAttr}]`);
    if (el === null || !scroller.contains(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.height === 0) continue;
    anchors.set(scroller, { el, offset: rect.top - view.top });
    return;
  }
  anchors.delete(scroller);
}

/** Whether `el` is held in place inside `scroller` (sticky or fixed, itself
 *  or a box between them). */
function isPinned(el: Element, scroller: HTMLElement): boolean {
  for (
    let box: Element | null = el;
    box !== null && box !== scroller;
    box = box.parentElement
  ) {
    const { position } = getComputedStyle(box);
    if (position === "sticky" || position === "fixed") return true;
  }
  return false;
}
