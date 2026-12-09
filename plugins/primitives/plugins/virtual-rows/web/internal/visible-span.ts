/**
 * The part of a scroller's content that can be on screen.
 *
 * A window takes its viewport from the scroller it finds by style
 * (`findScrollParent`). When that scroller grows with its content instead of
 * bounding it (a fill chain broken by a block box, an `overflow-x-auto`
 * wrapper, which computes `overflow-y: auto` too), its client box is the whole
 * region and cannot all be shown: a box above it clips it (the pane that
 * really scrolls), and the screen does. The window then draws the rows of
 * the part that shows — the scroller's client box clipped by every ancestor
 * that clips on the block axis and by the layout viewport — and follows the
 * scrolls of those ancestors.
 *
 * A scroller no taller than every box that clips it (and the screen) is
 * BOUNDED: what it shows is its own client box, exactly as before — no
 * ancestor is read on a scroll and no listener is added, so the common case
 * pays one comparison per scroller resize.
 */

/** `[top, bottom)` in the scroller's content coordinates (those of
 *  `scrollTop` and virtual-core's item `start`). Empty when `bottom <= top`. */
export interface VisibleSpan {
  top: number;
  bottom: number;
}

const CLIPPING_OVERFLOW = new Set([
  "hidden",
  "clip",
  "auto",
  "scroll",
  "overlay",
]);

/** Every ancestor's clip is read once per scroller: the windows of one
 *  scroller (a grouped list's, one per group) share it, and the walk's
 *  `getComputedStyle` calls are paid once. */
const clipsByScroller = new WeakMap<HTMLElement, readonly HTMLElement[]>();

function isDocumentScroller(el: HTMLElement): boolean {
  return (
    el === document.scrollingElement ||
    el === document.documentElement ||
    el === document.body
  );
}

/**
 * The ancestors above `scroller` that clip it on the block axis
 * (`overflow-y` other than `visible`, or `contain: paint`), nearest first.
 * The root and the body are left out: their overflow is the viewport's, read
 * as the screen (`innerHeight`).
 */
export function clippingAncestors(
  scroller: HTMLElement,
): readonly HTMLElement[] {
  const known = clipsByScroller.get(scroller);
  if (known !== undefined) return known;
  const out: HTMLElement[] = [];
  let node = scroller.parentElement;
  while (node !== null && !isDocumentScroller(node)) {
    const style = getComputedStyle(node);
    // `overflow` is computed on every element but clips only a box that
    // has one of its own: an inline box or `display: contents` clips nothing
    // (and its 0 client height would read as a clip that shows nothing).
    if (style.display === "contents" || style.display === "inline") {
      node = node.parentElement;
      continue;
    }
    if (
      CLIPPING_OVERFLOW.has(style.overflowY) ||
      /\b(paint|strict|content)\b/.test(style.contain)
    ) {
      out.push(node);
    }
    node = node.parentElement;
  }
  clipsByScroller.set(scroller, out);
  return out;
}

/**
 * The layout viewport's height: the frame `getBoundingClientRect` measures
 * in. Never `innerHeight` alone — on iOS that is the VISUAL viewport, which
 * pinch-zoom and the keyboard shrink while the layout stays (a full-height
 * list would read as taller than its screen). The root's client height is
 * the layout viewport less a scrollbar; `innerHeight` stands in where the
 * root has no layout (jsdom).
 */
function layoutViewportHeight(): number {
  return Math.max(document.documentElement.clientHeight, window.innerHeight);
}

/**
 * What `scroller` shows: `null` when it is bounded (no taller than any box
 * that clips it, nor than the screen — its own client box shows), else the
 * span of its content inside every clip. A layout read: call it where layout
 * is computed (after layout, a resize observer's callback) or on an
 * imperative call.
 */
export function readVisibleSpan(
  scroller: HTMLElement,
  clips: readonly HTMLElement[],
): VisibleSpan | null {
  if (isDocumentScroller(scroller)) return null;
  const height = scroller.clientHeight;
  const screen = layoutViewportHeight();
  let cap = screen;
  for (const clip of clips) cap = Math.min(cap, clip.clientHeight);
  // 1 px of slack: a fill scroller's rounded client height against its
  // parent's.
  if (height <= cap + 1) return null;
  const clientTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  let top = Math.max(clientTop, 0);
  let bottom = Math.min(clientTop + height, screen);
  for (const clip of clips) {
    const clipTop = clip.getBoundingClientRect().top + clip.clientTop;
    top = Math.max(top, clipTop);
    bottom = Math.min(bottom, clipTop + clip.clientHeight);
  }
  const toContent = scroller.scrollTop - clientTop;
  return {
    top: top + toContent,
    bottom: Math.max(top, bottom) + toContent,
  };
}

const USER_SCROLLABLE = new Set(["auto", "scroll", "overlay"]);

/**
 * The boxes that can scroll `scroller`'s content, innermost first: the
 * scroller, each clipping ancestor the user can scroll too (`overflow-y`
 * auto / scroll — never a `hidden` or `clip` one: a script can move it, the
 * user could never move it back), then the document — the chain
 * auto-scroll's `scrollChainBy` takes. A scroll written to an unbounded
 * scroller alone moves nothing (its content does not overflow it). An
 * imperative call (a reveal): its style reads are not a frame's work.
 */
export function scrollChain(
  scroller: HTMLElement,
  clips: readonly HTMLElement[],
): HTMLElement[] {
  return [
    scroller,
    ...clips.filter((clip) =>
      USER_SCROLLABLE.has(getComputedStyle(clip).overflowY),
    ),
    (document.scrollingElement ?? document.documentElement) as HTMLElement,
  ];
}

/** Where a scroll command puts a row in the visible span. */
export type SpanAlign = "auto" | "start" | "center" | "end";

/** How far the content must scroll for `[start, end)` to sit at `align` in
 *  `span` (`auto`: only when it is not wholly inside, to the nearer edge). */
export function deltaToShow(
  span: VisibleSpan,
  start: number,
  end: number,
  align: SpanAlign,
): number {
  switch (align) {
    case "start":
      return start - span.top;
    case "end":
      return end - span.bottom;
    case "center":
      return (start + end) / 2 - (span.top + span.bottom) / 2;
    case "auto":
      if (start < span.top) return start - span.top;
      if (end > span.bottom) return end - span.bottom;
      return 0;
  }
}
