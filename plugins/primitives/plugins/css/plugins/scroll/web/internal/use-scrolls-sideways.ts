import { useLayoutEffect, useRef } from "react";

/** How many marked boxes each path box lies above: two wide tables in one
 *  pane share their path from the pane down to where they part. */
const pathMarks = new WeakMap<HTMLElement, number>();

/** What {@link useScrollsSideways} hands back to the box's owner. */
export interface SidewaysMark {
  /**
   * Run `read` in the layout this box's mark is not part of: while the mark is
   * on, it is lifted from the box and from every path box only this box marks,
   * `read` runs (its layout reads force that layout, once), and the mark is
   * put back before anything paints. Off, `read` just runs.
   *
   * The mark changes the layout it is decided from: every path box is sized
   * to its content (`fit-content`, at least its parent). A box that
   * overflowed its room "fits" once its path grew to it, and a decision read
   * off the marked layout unmarks it again — every pass
   * (report-1797139729-bszl5p: Home's table on a wide screen, its 932px column
   * grown to the pane by the mark, 10 passes of 932 ↔ 1324px in one frame);
   * a path box shrunk to its content keeps a table that fits a widened pane
   * "overflowing", marked for good. Whether the box needs the mark is a
   * question about the layout without it.
   */
  unmarked<T>(read: () => T): T;
}

/**
 * Declares that `box` is wider than its pane and scrolls it sideways, while
 * `active`: the box is marked `data-scrolls-x` (the enclosing `Scroll` opens its
 * horizontal overflow) and every box from it up to that `Scroll` — the scroller
 * included — `data-scroll-x-path`, which `scroll.css` keys on: the path grows to
 * the box and everything off it pins to the visible left edge.
 *
 * The path is named by the box, not found by the stylesheet. A selector that
 * found it (`… :has([data-scrolls-x])` on an unanchored compound) made every
 * element in every pane a `:has()` subject, so ANY insertion in a pane — a fold
 * mounting its content, a live row — restyled the whole pane: hundreds of
 * milliseconds on a long transcript, before the fold could move.
 *
 * Only a box inside a `Scroll` (`data-scroll-x-host`) may be marked; one that
 * is not is a broken assumption, and throws.
 *
 * Whether the box overflows is read through the returned
 * {@link SidewaysMark.unmarked}: the mark grows the boxes the answer is read
 * from.
 */
export function useScrollsSideways(
  box: HTMLElement | null,
  active: boolean,
): SidewaysMark {
  // The applied mark — the box and its path — while it is on.
  const applied = useRef<{ box: HTMLElement; path: HTMLElement[] } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!active || box === null) return;
    const path: HTMLElement[] = [];
    let host: HTMLElement | null = null;
    for (let n = box.parentElement; n; n = n.parentElement) {
      path.push(n);
      if (n.hasAttribute("data-scroll-x-host")) {
        host = n;
        break;
      }
    }
    if (host === null)
      throw new Error(
        "useScrollsSideways: the box is not inside a <Scroll> (data-scroll-x-host)",
      );
    box.setAttribute("data-scrolls-x", "");
    for (const el of path) {
      pathMarks.set(el, (pathMarks.get(el) ?? 0) + 1);
      el.setAttribute("data-scroll-x-path", "");
    }
    applied.current = { box, path };
    return () => {
      applied.current = null;
      box.removeAttribute("data-scrolls-x");
      for (const el of path) {
        const left = (pathMarks.get(el) ?? 1) - 1;
        if (left > 0) {
          pathMarks.set(el, left);
          continue;
        }
        pathMarks.delete(el);
        el.removeAttribute("data-scroll-x-path");
      }
    };
  }, [box, active]);

  return {
    unmarked: (read) => readUnmarked(applied.current, read),
  };
}

/** Run `read` with the mark lifted from the box and from every path box only
 *  it marks (a path box another wide table also marks keeps its mark, as it
 *  would were this box never marked), and put it back. */
function readUnmarked<T>(
  mark: { box: HTMLElement; path: HTMLElement[] } | null,
  read: () => T,
): T {
  if (mark === null) return read();
  const own = mark.path.filter((el) => pathMarks.get(el) === 1);
  mark.box.removeAttribute("data-scrolls-x");
  for (const el of own) el.removeAttribute("data-scroll-x-path");
  try {
    return read();
  } finally {
    mark.box.setAttribute("data-scrolls-x", "");
    for (const el of own) el.setAttribute("data-scroll-x-path", "");
  }
}
