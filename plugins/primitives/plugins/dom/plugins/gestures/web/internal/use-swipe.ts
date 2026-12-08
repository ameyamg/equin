import { useEffect, type RefObject } from "react";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import {
  isFingerPointer,
  isPhysicalTouch,
} from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { wasPickedUp } from "./hold-feedback";
import {
  createSwipeTracker,
  swipeAxisOf,
  touchActionAllows,
  type SwipeDirection,
  type SwipeEdge,
  type SwipePoint,
  type SwipeRelease,
} from "../../core";

interface SwipeBaseOptions {
  /** The axis the swipe runs along; omit for an edge swipe (the edge says). */
  axis?: "x" | "y";
  /** An edge swipe: only a touch starting at this edge of the element, and
   *  only travel into it — a stack's Back. */
  edge?: SwipeEdge;
  /** How close to the edge (px) an edge swipe must start. Default 24. */
  edgeWidth?: number;
  /**
   * The element whose box the swipe is measured against (its extent decides
   * the 30% commit) when that is not the swiped element itself — a sheet
   * dragged down by its grabber commits at 30% of the SHEET's height, not of
   * the grabber's. Read at each touch's start. Default: the swiped element.
   */
  measure?: () => Element | null;
  /** Off: no listeners at all. Default on. */
  enabled?: boolean;
  /**
   * The swipe runs over content that scrolls along its axis (a sheet's
   * list): a finger heading the way the content under it can still scroll is
   * the scroll's, and the swipe takes the finger only where that content is
   * already at its end — a list at its top drags its sheet down, a list
   * scrolled down scrolls back up. Decided on the finger's first move along
   * the axis, for the whole touch (a browser lets no move be cancelled once
   * it has scrolled, so a scroll that reaches the top does not hand over
   * mid-touch). Read at each move. Default off: the swipe's axis never
   * scrolls inside the element.
   */
  afterScroll?: boolean;
  /** The finger moved the swipe to `offset` px along its axis — draw it. */
  onMove?(offset: number): void;
}

/**
 * What a release means is decided by the swipe (past 30% or a flick: do the
 * thing, else spring back) — or, for a surface with several resting places
 * (a sheet's detents), handed over whole: `onRelease` gets where the finger
 * let go and how fast, and the surface settles itself (`settleIndex`).
 */
export type UseSwipeOptions = SwipeBaseOptions &
  (
    | {
        /** Released far or fast enough: do the thing. */
        onSwipe(direction: SwipeDirection): void;
        /** Released short and slow, or a second finger joined: spring back. */
        onCancel?(): void;
        onRelease?: never;
      }
    | {
        /** Let go: where, and how fast. */
        onRelease(release: SwipeRelease): void;
        /** A second finger joined, or the touch was taken away: spring back. */
        onCancel?(): void;
        onSwipe?: never;
      }
  );

/**
 * Which swipe holds each touch, by the event that began it (a `touchstart`,
 * or a finger-mouse's `pointerdown`): the first swipe to lock onto its axis.
 * Every swipe under the finger follows the touch until then, and stands down
 * once another holds it. Moves reach the swipes from the target outwards, so
 * of two that lock on the same move the innermost holds it (an app embedded
 * in a pane runs its own Back, never both); a vertical sheet drag and an edge
 * Back around it each get the touches that go their way.
 */
const holders = new WeakMap<Event, object>();

/** What `holders` names for a touch the browser scrolls (`afterScroll`
 *  let it go): no swipe takes it after that. */
const SCROLL = {};

/**
 * The elements whose swipe took each touch at its start, by its start event.
 * Their own `touch-action` (a grabber's `touch-none`) is there for that
 * swipe, which competes for the touch by axis (`holders`), so a swipe around
 * them does not read it as content that keeps its drags — on that touch
 * only: where their swipe does not start (an edge swipe off its edge), their
 * `touch-action` guards them as any element's does.
 */
const startedOn = new WeakMap<Event, Set<Element>>();

/**
 * Controls a finger drags by design: a range input, a slider, a scrollbar.
 * A swipe never takes a touch that starts on one, whatever its
 * `touch-action` (a native range input declares none) — the drag is the
 * control's.
 */
const DRAGGED_CONTROL =
  'input[type="range"], [role="slider"], [role="scrollbar"]';

/**
 * Whether the swipe on `el` may take a touch starting on `start`: nothing
 * between them is a dragged control, or keeps the drags along `axis` for
 * itself (its `touch-action`, skipping the elements of swipes that took
 * this touch's start: `startedOn`).
 */
function swipeMayTake(e: Event, axis: "x" | "y", el: Element): boolean {
  for (
    let node = e.target instanceof Element ? e.target : null;
    node !== null && node !== el;
    node = node.parentElement
  ) {
    if (node.matches(DRAGGED_CONTROL)) return false;
    if (startedOn.get(e)?.has(node)) continue;
    if (!touchActionAllows(getComputedStyle(node).touchAction, axis))
      return false;
  }
  return true;
}

/**
 * Whether a mouse press landed on its target's scrollbar (outside the
 * target's padding box, which `offsetX/Y` are measured from — before it on a
 * right-to-left box's left scrollbar): dragging its thumb is a scroll, never a
 * swipe. An overlay scrollbar takes no room and cannot be told apart; a press
 * on the far border of a box that overflows reads as one too.
 */
function onScrollbar(e: PointerEvent): boolean {
  const t = e.target;
  if (!(t instanceof Element)) return false;
  return (
    (t.scrollHeight > t.clientHeight &&
      (e.offsetX < 0 || e.offsetX >= t.clientWidth)) ||
    (t.scrollWidth > t.clientWidth && e.offsetY >= t.clientHeight)
  );
}

/**
 * Whether a touch on `start` may pan on `axis`: every element from it up to
 * `within` (exclusive; the root when omitted) must allow it — the effective
 * `touch-action` is their intersection. When not, something on the way keeps
 * those drags for itself (a map, a canvas, a slider): the browser does not
 * scroll for it, and a swipe over it is that element's, not the swipe's.
 */
export function touchMayPan(
  start: EventTarget | null,
  axis: "x" | "y",
  within?: Element,
): boolean {
  for (
    let node = start instanceof Element ? start : null;
    node !== null && node !== within;
    node = node.parentElement
  ) {
    if (!touchActionAllows(getComputedStyle(node).touchAction, axis))
      return false;
  }
  return true;
}

/**
 * Whether content between `start` and `within` (both included) can still
 * scroll for a finger moving `toward` along `axis` (+1: down / right, which
 * brings in what is above / to the left). Only boxes that scroll by a finger
 * count (`overflow` auto or scroll); a hidden overflow is not a scroller.
 * A box on the way whose `touch-action` keeps the axis ends the chain: the
 * browser scrolls nothing above it for this touch.
 */
function scrollChainCanScroll(
  start: EventTarget | null,
  axis: "x" | "y",
  toward: 1 | -1,
  within: Element,
): boolean {
  for (
    let node = start instanceof Element ? start : null;
    node !== null;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node);
    // A box keeping this axis's drags (a grabber's `touch-none`): the browser
    // pans nothing at or above it for this touch.
    if (!touchActionAllows(style.touchAction, axis)) return false;
    const overflow = axis === "y" ? style.overflowY : style.overflowX;
    if (overflow === "auto" || overflow === "scroll") {
      const pos = axis === "y" ? node.scrollTop : node.scrollLeft;
      const max =
        axis === "y"
          ? node.scrollHeight - node.clientHeight
          : node.scrollWidth - node.clientWidth;
      // Half a pixel: a fractional scroll position at an end is that end.
      if (toward > 0 ? pos > 0.5 : pos < max - 0.5) return true;
    }
    if (node === within) break;
  }
  return false;
}

/**
 * Eats the click a swiping mouse's release makes (a finger's swipe makes
 * none): the next click, if it comes in the release's own task.
 */
function eatNextClick(): void {
  const eat = (e: MouseEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", eat, true), 0);
}

function sample(t: Touch, time: number): SwipePoint {
  return { x: t.clientX, y: t.clientY, t: time };
}

/**
 * A one-finger swipe on `ref`'s element, by touch: the edge swipe a stack
 * goes Back with, a sheet's swipe to dismiss, swiping between previews.
 *
 * Touch events, not pointer events, so the element keeps its `touch-action`
 * and scrolls as before across the swipe. Moves that head along the swipe
 * are cancelled from the first one (inside the slop too: once a browser lets
 * one through and starts scrolling, it makes the rest uncancellable), and
 * once the swipe locks onto its axis every move is cancelled, so the page
 * does not scroll or bounce under it. A finger that moves across the axis
 * first is a scroll, and the swipe lets it go. So a swipe's own axis does
 * not scroll inside the element (a horizontal swipe over a sideways
 * scroller takes its touches); and Safari's own left-edge Back cannot be
 * cancelled — an edge swipe there competes with it.
 *
 * One touch is one swipe: every swipe that took its start follows it, and the
 * first to lock onto its axis holds it (`holders`) — the innermost when two
 * lock on the same move — while the others stand down. A control a finger
 * drags (a range input, a slider, a scrollbar) is never swiped over.
 *
 * A mouse swipes only while Touch mode forces touch in this window (input-mode's
 * `isFingerPointer`: a laptop trying the touch layout), by pointer events with
 * its main button — the same recogniser, the same `touch-action` reading.
 * Once it locks, the page's text selection is held off and the release's
 * click is eaten (a finger's swipe makes no click). Otherwise a pointer that
 * can hover drags, and a stack's Back is its button.
 */
export function useSwipe(
  ref: RefObject<HTMLElement | null>,
  options: UseSwipeOptions,
): void {
  const { axis, edge, edgeWidth, enabled = true } = options;
  const latest = useLatestRef(options);

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const tracker = createSwipeTracker({ axis, edge, edgeWidth });
    /** This swipe, as `holders` names it. */
    const me = {};
    const swipeAxis = swipeAxisOf({ axis, edge });
    let id: number | null = null;
    /** The mouse acting as a finger whose press is being read, if any. */
    let mouse: number | null = null;
    let swiping = false;
    /** The event that began the press, where it landed, and its first point. */
    let startEvent: Event | null = null;
    let origin: SwipePoint | null = null;
    /** Whether `afterScroll` has settled whose this finger is. */
    let decided = false;

    const begin = (e: Event, p: SwipePoint) => {
      const started = startedOn.get(e) ?? new Set<Element>();
      started.add(el);
      startedOn.set(e, started);
      startEvent = e;
      origin = p;
      decided = false;
    };

    /** Another swipe locked onto this touch first. */
    const heldElsewhere = (): boolean => {
      const holder = startEvent === null ? undefined : holders.get(startEvent);
      return holder !== undefined && holder !== me;
    };
    /** Locks onto the touch: false when another swipe holds it already. */
    const hold = (): boolean => {
      if (startEvent === null || heldElsewhere()) return false;
      holders.set(startEvent, me);
      return true;
    };

    /**
     * Whether the finger, now at `p`, is no longer the swipe's: another
     * swipe locked onto it first, an item's
     * hold picked it up (sortable-list's touch drag — the drag has it), or,
     * with `afterScroll`, its first move along the axis heads where the
     * content under it can still scroll.
     */
    const yields = (p: SwipePoint): boolean => {
      if (startEvent !== null && wasPickedUp(startEvent)) return true;
      if (heldElsewhere()) return true;
      if (decided || !latest.current.afterScroll || origin === null)
        return false;
      const along = swipeAxis === "y" ? p.y - origin.y : p.x - origin.x;
      const across = swipeAxis === "y" ? p.x - origin.x : p.y - origin.y;
      if (along === 0 || Math.abs(along) <= Math.abs(across)) return false;
      decided = true;
      if (
        !scrollChainCanScroll(
          startEvent?.target ?? null,
          swipeAxis,
          along > 0 ? 1 : -1,
          el,
        )
      )
        return false;
      // The browser scrolls it: no swipe around takes it after that.
      if (startEvent !== null) holders.set(startEvent, SCROLL);
      return true;
    };

    /** The finger lifted at `point`, or (null) the touch was taken away — a
     *  cancelled touch or a second finger never commits. */
    const finish = (point: SwipePoint | null) => {
      const was = swiping;
      id = null;
      endMouse();
      swiping = false;
      const end = tracker.end(point);
      const options = latest.current;
      if (point !== null && end.kind !== "none" && options.onRelease)
        options.onRelease({ offset: end.offset, velocity: end.velocity });
      else if (point !== null && end.kind === "commit" && options.onSwipe)
        options.onSwipe(end.direction);
      else if (was) options.onCancel?.();
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        if (id !== null) finish(null);
        return;
      }
      const t = e.changedTouches[0];
      if (!t) return;
      const box = (latest.current.measure?.() ?? el).getBoundingClientRect();
      id = null;
      if (!tracker.start(sample(t, e.timeStamp), box)) return;
      // The swiped element's own `touch-action` is not asked: a grabber that
      // IS the swipe claims its touches for it.
      if (!swipeMayTake(e, swipeAxis, el)) {
        // Not ours: forget the start, so the next move is not read against it.
        tracker.end(null);
        return;
      }
      id = t.identifier;
      begin(e, sample(t, e.timeStamp));
    };

    const own = (list: TouchList): Touch | null => {
      for (const t of Array.from(list)) if (t.identifier === id) return t;
      return null;
    };

    const onMove = (e: TouchEvent) => {
      if (id === null) return;
      const t = own(e.changedTouches);
      if (!t) return;
      const p = sample(t, e.timeStamp);
      if (yields(p)) {
        // Not ours after all: the browser scrolls, or the drag moves.
        finish(null);
        return;
      }
      const move = tracker.move(p);
      if (move.kind === "rejected") {
        id = null;
        return;
      }
      if (move.kind === "pending") {
        if (move.leaning && e.cancelable) e.preventDefault();
        return;
      }
      if (!swiping && !hold()) {
        finish(null);
        return;
      }
      swiping = true;
      // Ours now: the page must not scroll (or bounce) under the swipe.
      if (e.cancelable) e.preventDefault();
      latest.current.onMove?.(move.offset);
    };

    const onEnd = (e: TouchEvent) => {
      if (id === null) return;
      const t = own(e.changedTouches);
      if (!t) return;
      finish(e.type === "touchend" ? sample(t, e.timeStamp) : null);
    };

    // A mouse acting as a finger: its press on the element, then its moves
    // and release wherever they go (the window), for the press's length.
    const noSelect = (e: Event) => e.preventDefault();
    const endMouse = () => {
      if (mouse === null) return;
      mouse = null;
      window.removeEventListener("pointermove", onMouseMove, true);
      window.removeEventListener("pointerup", onMouseEnd, true);
      window.removeEventListener("pointercancel", onMouseEnd, true);
      document.removeEventListener("selectstart", noSelect, true);
    };
    const mouseSample = (e: PointerEvent): SwipePoint => ({
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
    });

    const onMouseDown = (e: PointerEvent) => {
      // A mouse acting as a finger (a real touch is the touch events').
      if (isPhysicalTouch(e.pointerType) || e.button !== 0) return;
      if (id !== null || mouse !== null || !isFingerPointer(e.pointerType))
        return;
      const box = (latest.current.measure?.() ?? el).getBoundingClientRect();
      if (!tracker.start(mouseSample(e), box)) return;
      if (onScrollbar(e) || !swipeMayTake(e, swipeAxis, el)) {
        tracker.end(null);
        return;
      }
      mouse = e.pointerId;
      begin(e, mouseSample(e));
      window.addEventListener("pointermove", onMouseMove, true);
      window.addEventListener("pointerup", onMouseEnd, true);
      window.addEventListener("pointercancel", onMouseEnd, true);
    };

    const onMouseMove = (e: PointerEvent) => {
      if (e.pointerId !== mouse) return;
      const p = mouseSample(e);
      if (yields(p)) {
        finish(null);
        return;
      }
      const move = tracker.move(p);
      if (move.kind === "rejected") {
        endMouse();
        return;
      }
      if (move.kind === "pending") return;
      if (!swiping && !hold()) {
        finish(null);
        return;
      }
      if (!swiping) {
        // Ours now: what the press began selecting is let go, and nothing
        // more is selected until the release.
        window.getSelection()?.removeAllRanges();
        document.addEventListener("selectstart", noSelect, true);
      }
      swiping = true;
      latest.current.onMove?.(move.offset);
    };

    const onMouseEnd = (e: PointerEvent) => {
      if (e.pointerId !== mouse) return;
      if (swiping && e.type === "pointerup") eatNextClick();
      finish(e.type === "pointerup" ? mouseSample(e) : null);
    };

    // touchmove must be non-passive, or its preventDefault is ignored.
    el.addEventListener("pointerdown", onMouseDown);
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      endMouse();
      el.removeEventListener("pointerdown", onMouseDown);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [ref, enabled, axis, edge, edgeWidth, latest]);
}
