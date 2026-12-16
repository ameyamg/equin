import { SCROLLER_FOLLOWS_ATTR } from "./scroller-marks";
import { ownerOfScroller } from "./scroll-owner";

/**
 * A scroller's end held where the viewport's bottom is, so content shrinking
 * under the reader never moves what they see.
 *
 * A scroller whose content gets shorter while the reader is at (or near) its
 * end clamps its offset: everything on screen slides DOWN by however much the
 * content lost — a row marked done at the bottom of a list pulls the rows
 * above it under the pointer, so the next click lands on the wrong row. A
 * shrink announced through {@link holdScrollRoom} is absorbed instead: the
 * scroller's end never comes up past where the viewport's bottom was (its
 * FLOOR), the rows below the leaver move up into its place and an empty
 * space is left at the end.
 *
 * The end is held by a marker, not by measuring what leaves: a 1px box,
 * the scroller's FIRST child, relatively positioned so its bottom sits on the
 * floor (it takes no room in the flow). First, so its place in the flow is
 * the top of the content, which nothing below moves: a last child rides up
 * with the content's end as it shrinks (Mail's rows are in the scroller's
 * flow — measured: a Done at the bottom still moved the list 14 px of 41). The scroll height is then at least
 * the floor whatever the content does, so the caller never says by how much
 * it shrinks — a windowed or nested list cannot always measure that, and an
 * amount too small clamps all the same. Padding would not do: a pane's
 * content overflows from inside a full-height child, below which the
 * scroller's padding sits, far above the content's end.
 *
 * The floor only ever goes up: it follows the viewport's bottom as the
 * reader scrolls up, so the room shrinks with it and nothing on screen moves
 * when it goes. It is never re-measured from the content — a paged list
 * reacting to the scroller (rows released into placeholders, anchoring)
 * changes the content too, and a room that followed it fed the loop. The
 * marker goes once every shrink has landed and the content reaches past the
 * floor (at landing, or at a later scroll).
 */

interface Held {
  /** Where the scroller's end must stay at least (scroll coordinates). */
  floor: number;
  /** Shrinks announced and not landed yet, each with the element it keeps
   *  on screen (null: none). */
  pending: Map<object, Anchor | null>;
  /** The frame keeping the anchors, while any shrink has one. */
  frame: number | null;
  /**
   * The scroller's own inline `overflow-anchor`, while the browser's scroll
   * anchoring is switched off for a landing shrink's anchor (null: on).
   */
  browserAnchoring: string | null;
  marker: HTMLElement;
  /** The marker's current offset from its place in the flow, px. */
  offset: number;
  onScroll: () => void;
}

/** An element kept at its on-screen top while a shrink lands. */
interface Anchor {
  el: Element;
  top: number;
}

const held = new WeakMap<HTMLElement, Held>();

export interface HoldScrollRoomOptions {
  /**
   * The element the shrink hangs from (a collapsed section's header, a
   * fold's trigger), kept where it is on screen until the shrink lands. In
   * the flow it never moves (the end is held); it matters when it is PINNED
   * (sticky): a pinned header whose own section folds away is carried off
   * with its section's end — measured on Mail's Inbox, from 48 px to
   * -2060 px, the screen left empty. So while the shrink lands the scroller
   * follows it, frame by frame, back to where it was on screen. Ignored when
   * it is not on screen as the hold is taken.
   */
  anchor?: Element | null;
}
export interface ScrollRoomHold {
  /**
   * The announced shrink has landed in layout (the rows are gone), or will
   * not happen (the motion was cancelled).
   */
  landed(): void;
}

/**
 * Announce that `scroller`'s content is about to get shorter (rows folding
 * away, a section collapsing) and keep the viewport where it is through it.
 * Call it before the shrink reaches layout — the end is held at once — and
 * call `landed()` once it has.
 */
export function holdScrollRoom(
  scroller: HTMLElement,
  { anchor = null }: HoldScrollRoomOptions = {},
): ScrollRoomHold {
  // An owned scroller has one writer, its owner: the hold neither marks its
  // end nor moves it, it only declares the fold's motion, so the owner looks
  // at every frame of it (a fold tween fires no event). The owner's own room
  // and anchor rule do what the hold did. Compensates for: rollout — the fold
  // clock still calls the hold until it declares its motion itself (plan
  // task 5, task-1797374169-4kx109).
  const owner = ownerOfScroller(scroller);
  if (owner !== undefined) {
    const token = {};
    owner.motionStart(token);
    return { landed: () => owner.motionEnd(token) };
  }
  // A stick-to-bottom follower pins its own bottom: holding its end would
  // only push its bottom away.
  if (scroller.hasAttribute(SCROLLER_FOLLOWS_ATTR)) return NOTHING_HELD;
  // The document's own scroller holds nothing: the marker would be a child
  // of <html>, measured against a box that scrolls itself. Every fold calls
  // this now (the fold clock), so a fold in a page the document scrolls (a
  // popover's body, a static page) must not reach it. A gap, not a flaw:
  // the app's panes all scroll inside the page.
  if (
    scroller === document.documentElement ||
    scroller === document.scrollingElement ||
    scroller === document.body
  )
    return NOTHING_HELD;
  let state = held.get(scroller);
  // At the top there is no offset to clamp: a shrink moves nothing on screen.
  // (Most folds — a sidebar, a popover, a short page — are here.)
  if (state === undefined && scroller.scrollTop <= 0) return NOTHING_HELD;
  if (state === undefined) {
    const style = getComputedStyle(scroller);
    // No flaw: a grid scroller would give the marker a cell of its own,
    // moving the content; none of the app's scrollers is one today.
    if (style.display.endsWith("grid")) return NOTHING_HELD;
    const marker = document.createElement("div");
    marker.setAttribute("aria-hidden", "true");
    marker.dataset.scrollRoom = "";
    // 1px tall, pulled up by its own height: no room in the flow, and a box
    // with an area (an empty one adds nothing to the scroll height). In a
    // flex scroller its bottom margin takes back the gap it would open.
    const gap = parseFloat(style.rowGap) || 0;
    Object.assign(marker.style, {
      position: "relative",
      height: "1px",
      marginTop: "-1px",
      marginBottom: `${-gap}px`,
      visibility: "hidden",
      pointerEvents: "none",
      overflowAnchor: "none",
    });
    scroller.prepend(marker);
    state = {
      floor: scroller.scrollTop + scroller.clientHeight,
      pending: new Map(),
      frame: null,
      browserAnchoring: null,
      marker,
      offset: 0,
      onScroll: () => update(scroller),
    };
    held.set(scroller, state);
    scroller.addEventListener("scroll", state.onScroll, { passive: true });
  }
  const shrink = {};
  state.pending.set(shrink, anchorOnScreen(scroller, anchor));
  update(scroller);
  keepAnchors(scroller);
  return {
    landed: () => {
      const current = held.get(scroller);
      if (current === undefined || !current.pending.has(shrink)) return;
      // Its last frame (the fold's end) is laid out by now, and may not have
      // had a frame callback after it: put the anchor back once more.
      const last = current.pending.get(shrink);
      current.pending.delete(shrink);
      if (last && last.el.isConnected) {
        const moved = last.el.getBoundingClientRect().top - last.top;
        if (Math.abs(moved) >= 0.5) scroller.scrollTop += moved;
      }
      update(scroller);
    },
  };
}

const NOTHING_HELD: ScrollRoomHold = { landed: () => undefined };

function anchorOnScreen(
  scroller: HTMLElement,
  anchor: Element | null,
): Anchor | null {
  if (anchor === null) return null;
  const box = scroller.getBoundingClientRect();
  const { top, bottom } = anchor.getBoundingClientRect();
  if (bottom <= box.top || top >= box.bottom) return null;
  return { el: anchor, top };
}

/**
 * While a landing shrink has an anchor, put it back where it was on screen
 * every frame: the shrink is animated (a fold's tween), and a pinned anchor
 * moves with it. A frame callback runs after the frame's animations are
 * updated and before it paints, so no frame shows it carried off. Stops
 * once no landing shrink has one.
 */
function keepAnchors(scroller: HTMLElement): void {
  const state = held.get(scroller);
  if (state === undefined || state.frame !== null) return;
  const anchors = () =>
    [...state.pending.values()].filter((a): a is Anchor => a !== null);
  if (anchors().length === 0) return;
  const step = () => {
    state.frame = null;
    if (held.get(scroller) !== state) return;
    const live = anchors();
    if (live.length === 0) return;
    // The first anchor decides: two shrinks landing at once in one
    // scroller hang from the same place, or the later one's is below.
    const { el, top } = live[0]!;
    if (el.isConnected) {
      const moved = el.getBoundingClientRect().top - top;
      if (Math.abs(moved) >= 0.5) {
        scroller.scrollTop += moved;
        update(scroller);
      }
    }
    if (held.get(scroller) === state) state.frame = requestAnimationFrame(step);
  };
  state.frame = requestAnimationFrame(step);
}

/**
 * Move the floor up to the viewport's bottom if the reader scrolled up, put
 * the marker's bottom on it, and let go once nothing needs it.
 */
function update(scroller: HTMLElement): void {
  const state = held.get(scroller)!;
  state.floor = Math.min(
    state.floor,
    scroller.scrollTop + scroller.clientHeight,
  );
  const offset =
    state.offset + (state.floor - markerBottom(scroller, state.marker));
  if (Math.abs(offset - state.offset) >= 0.5) {
    state.offset = offset;
    state.marker.style.top = `${offset}px`;
  }
  syncBrowserAnchoring(scroller, state);
  // Nothing is still landing, and the content alone reaches past the floor
  // (the scroll height is not the marker's) or the reader is back at the top
  // (no offset left to clamp): let go.
  if (
    state.pending.size === 0 &&
    (scroller.scrollHeight > state.floor + 1 || scroller.scrollTop <= 0)
  ) {
    if (state.frame !== null) cancelAnimationFrame(state.frame);
    state.marker.remove();
    scroller.removeEventListener("scroll", state.onScroll);
    held.delete(scroller);
  }
}

/**
 * While a landing shrink has an anchor, the browser's scroll anchoring is off
 * on the scroller: the hold has said what stays on screen, and the browser's
 * anchoring answers the same question with an anchor of its own — the first
 * box on screen, often inside the content folding away (Mail: a message's
 * body under its pinned header). The two are not idempotent: each offset the
 * browser wrote read here as the reader scrolling up, lowered the floor, and
 * the view slid through the whole fold. A shrink with no anchor on screen
 * (content folding away above the viewport) keeps the browser's anchoring:
 * there it is what holds the view still.
 */
function syncBrowserAnchoring(scroller: HTMLElement, state: Held): void {
  const anchored = [...state.pending.values()].some((a) => a !== null);
  if (anchored && state.browserAnchoring === null) {
    state.browserAnchoring = scroller.style.overflowAnchor;
    scroller.style.overflowAnchor = "none";
  } else if (!anchored && state.browserAnchoring !== null) {
    scroller.style.overflowAnchor = state.browserAnchoring;
    state.browserAnchoring = null;
  }
}

/** The marker's bottom edge, in the scroller's content coordinates. */
function markerBottom(scroller: HTMLElement, marker: HTMLElement): number {
  return (
    marker.getBoundingClientRect().bottom -
    scroller.getBoundingClientRect().top -
    scroller.clientTop +
    scroller.scrollTop
  );
}
