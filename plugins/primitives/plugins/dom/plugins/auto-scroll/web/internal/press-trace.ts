/**
 * One frame of a watched press: where the pressed element is in its
 * scroller, and the scroller's own state that explains it.
 *
 * `top` is the element's LAYOUT top in the scroller's viewport (offsetTop
 * sums, less `scrollTop`), so a transform on it or an ancestor — a pressed
 * card's `:active` scale, a tween drawn as a translate — moves nothing:
 * what is judged is the scroller moving its content. Constant offsets
 * (borders, the offset parents' edges) are left in, since only its CHANGE
 * across frames is read. `visualTop` is the drawn top
 * (`getBoundingClientRect`, relative to the scroller's box), for the reader
 * of a report.
 */
export interface PressFrame {
  /** ms since the press. */
  t: number;
  top: number;
  visualTop: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  /** The scroller's drawn height (`getBoundingClientRect().height`): it is
   *  fractional where `clientHeight` is rounded. */
  height: number;
  /** A `holdScrollRoom` marker (`[data-scroll-room]`) is in the scroller. */
  room: boolean;
  /** The scroller's INLINE `overflow-anchor` ("" when not set). */
  overflowAnchor: string;
}

/**
 * How far the pressed element may move, in CSS px, before it counts. A
 * layout top is summed from integer `offsetTop`s, so a sub-pixel change in
 * the content above it can read as one whole pixel; one CSS px is still at
 * least one device pixel at every ratio, and the moves this catches are
 * tens to hundreds of px.
 */
export const PRESS_MOVE_THRESHOLD_PX = 1;

/** The frame furthest from where the press found the element, and by how
 *  much (signed: positive = moved down). */
export interface PressMove {
  by: number;
  at: number;
}

/** Fold one frame into the running peak. */
export function peakMove(
  first: PressFrame,
  peak: PressMove,
  frame: PressFrame,
): PressMove {
  const by = frame.top - first.top;
  return Math.abs(by) > Math.abs(peak.by) ? { by, at: frame.t } : peak;
}

export function movedPastThreshold(peak: PressMove): boolean {
  return Math.abs(peak.by) > PRESS_MOVE_THRESHOLD_PX;
}

/**
 * Whether the scroller's offset moved in any recorded frame. A press is
 * judged only then: the class watched is the scroller (a scroll writer, a
 * clamp, the browser's anchoring) moving what was pressed. Content reflowing
 * above the element with the offset still (a "More" disclosure that grows
 * its items above its own toggle, measured: Mail's sidebar, 96 px at
 * scrollTop 0) is the disclosure's own layout, which no scroll owner holds
 * today; filing it would file every such disclosure.
 */
export function scrollerMoved(frames: readonly PressFrame[]): boolean {
  const first = frames[0];
  if (first === undefined) return false;
  return frames.some(
    (f) => Math.abs(f.scrollTop - first.scrollTop) > PRESS_MOVE_THRESHOLD_PX,
  );
}

/** Two frames that say the same thing: a quiet frame is not recorded. */
export function sameFrame(a: PressFrame, b: PressFrame): boolean {
  return (
    Math.abs(a.top - b.top) < 0.01 &&
    Math.abs(a.visualTop - b.visualTop) < 0.01 &&
    Math.abs(a.scrollTop - b.scrollTop) < 0.01 &&
    a.scrollHeight === b.scrollHeight &&
    a.clientHeight === b.clientHeight &&
    Math.abs(a.height - b.height) < 0.01 &&
    a.room === b.room &&
    a.overflowAnchor === b.overflowAnchor
  );
}

/**
 * A press on an element the scroller clipped, that ended with it fully in
 * view, was a reveal the browser did for the press (focusing a half-hidden
 * field scrolls it in): the press asked for that move.
 */
export function wasReveal(
  clippedAtPress: boolean,
  last: { visualTop: number; elementHeight: number; viewHeight: number },
): boolean {
  if (!clippedAtPress) return false;
  const top = last.visualTop;
  const bottom = top + last.elementHeight;
  // Fully in view, or — taller than the view — filling it or aligned to its
  // top: as far into view as it can be.
  if (top >= -0.5 && bottom <= last.viewHeight + 0.5) return true;
  return (
    last.elementHeight > last.viewHeight &&
    ((top <= 0.5 && bottom >= last.viewHeight - 0.5) || Math.abs(top) <= 0.5)
  );
}
