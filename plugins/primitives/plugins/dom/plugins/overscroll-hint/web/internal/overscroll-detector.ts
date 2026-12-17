/**
 * The overscroll hint's driver: finds the scroll gestures that scrolled
 * nothing, and runs the rubber-band they stretch.
 *
 * One frame loop does everything, in order: it takes the frame's batch of
 * gestures (every delta since the last frame, summed — never just the latest),
 * decides whether the batch was wasted, advances the band's physics by the
 * frame's real time and the wasted delta, and draws. The physics
 * (`rubber-band.ts`) turns bursty input into a smooth out-and-back; the DOM
 * half (`bounce-surface.ts`) moves the content without breaking what a real
 * scroll keeps right.
 *
 * A batch is WASTED when no scroller on its gesture's chain scrolled during the
 * frame AND none of them has room left in the gesture's direction. The first
 * test alone is racy (under a fast flick a scroll event can land a frame late,
 * and the page would jump mid-scroll); a scroll event from a scroller off the
 * chain (a streaming log in another pane) says nothing about this gesture and
 * is ignored. The style and geometry reads happen once per frame, never on the
 * wheel path.
 */
import {
  lockSurface,
  scrollRange,
  scrollsOn,
  type Axis,
  type BounceSurface,
} from "./bounce-surface";
import { createPullRefresh, type PullRefreshHost } from "./pull-refresh";
import { createRubberBand, type RubberBand } from "./rubber-band";
import { createTouchOwnership } from "./touch-owner";
import { touchMayPan } from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import {
  listenForFrameInput,
  type FrameInput,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/reader-input/web";

/** Minimum dominant-axis delta (px) for a frame's batch to count. */
const MIN_DELTA = 2;
/** The dt assumed for a loop's first frame, which has no previous one to measure from. */
const FIRST_FRAME_MS = 1000 / 60;

/** Every gesture since the last frame. */
interface Batch {
  deltaX: number;
  deltaY: number;
  /** The latest gesture's target — the chain the batch is judged on. */
  target: Element;
  /** The latest gesture was a touch (its `touch-action` says whose it is). */
  touch: boolean;
  /** A scroller on the target's chain scrolled during the frame. */
  scrolled: boolean;
}

/** The bounce in progress: the surface it moves and the band it draws. */
interface Bounce {
  surface: BounceSurface;
  band: RubberBand;
}

/**
 * Install the global wasted-scroll detector. Returns a cleanup function that
 * removes every listener, cancels the frame loop, and puts back any surface
 * left mid-bounce.
 */
export function installOverscrollHint(
  refreshHost: PullRefreshHost,
): () => void {
  const refresh = createPullRefresh(refreshHost);
  // Whether the current touch is a pull — decided once, at its first
  // movement, never mid-gesture (see touch-owner.ts).
  const ownership = createTouchOwnership();
  let batch: Batch | null = null;
  let bounce: Bounce | null = null;
  let frameId: number | null = null;
  let lastTs: number | null = null;
  let touching = false; // finger down → the band holds where the finger put it
  let touchX = 0;
  let touchY = 0;

  function schedule(): void {
    frameId ??= requestAnimationFrame(frame);
  }

  function frame(ts: number): void {
    frameId = null;
    const dt = lastTs === null ? FIRST_FRAME_MS : ts - lastTs;
    lastTs = ts;

    const taken = batch;
    batch = null;
    const delta = taken ? wastedDelta(taken) : 0;

    if (!bounce) {
      lastTs = null;
      return;
    }
    bounce.band.frame(dt, delta, touching);
    bounce.surface.draw(bounce.band.offset);
    if (bounce.band.atRest && !touching) {
      endBounce();
      return;
    }
    // Held still under a finger: nothing moves until the finger does (a
    // touchmove) or lifts (a touchend), and each of those schedules a frame.
    // Looping on would redraw the same offset every frame for as long as the
    // finger rests — a 60/s write of unchanged styles, and a page that never
    // idles. The next frame measures its dt from scratch, not across the wait.
    if (bounce.band.still) {
      lastTs = null;
      return;
    }
    schedule();
  }

  /**
   * The part of a frame's batch that was wasted, along the bounce's axis — 0
   * when nothing was. Locks the bounce onto its surface on the first one.
   */
  function wastedDelta(b: Batch): number {
    // A pull to refresh owns its touch until it is let go: every move feeds
    // it, back up included (the content may scroll under that — it is not
    // wasted, and still un-pulls the disc).
    if (refresh.active) {
      if (b.touch) refresh.pull(-b.deltaY);
      return 0;
    }
    if (b.scrolled) return 0;
    const axis: Axis = Math.abs(b.deltaX) > Math.abs(b.deltaY) ? "x" : "y";
    const delta = axis === "x" ? b.deltaX : b.deltaY;
    if (Math.abs(delta) < MIN_DELTA) return 0;
    // A touch the page claimed (a dial, a slider: `touch-action` forbids the
    // pan) never scrolls by design — the touch twin of `defaultPrevented`.
    if (b.touch && !touchMayPan(b.target, axis)) return 0;
    if (hasRoomToScroll(b.target, axis, delta)) return 0;
    // A finger pulling down past the top never bounces: it is the phone's
    // pull to refresh when the touch STARTED as one (ours, decided by
    // `ownership`; the browser's own when the page scrolls as a document),
    // else nothing — a scroll that reached the top mid-gesture stays a
    // scroll, and a touch something else held is that thing's.
    if (b.touch && axis === "y" && delta < 0) {
      if (ownership.owner === "pull") refresh.pull(-delta);
      return 0;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;

    const el = pickSurface(b.target, axis);
    if (!(el instanceof HTMLElement)) return 0;
    if (bounce && (bounce.surface.el !== el || bounce.surface.axis !== axis)) {
      endBounce();
    }
    if (!bounce) {
      const surface = lockSurface(el, axis, delta);
      if (!surface) return 0;
      bounce = { surface, band: createRubberBand() };
    }
    return delta;
  }

  function endBounce(): void {
    bounce?.surface.release();
    bounce = null;
    lastTs = null;
  }

  function record(
    deltaX: number,
    deltaY: number,
    target: EventTarget | null,
    touch: boolean,
  ): void {
    if (!(target instanceof Element)) return;
    batch = {
      deltaX: (batch?.deltaX ?? 0) + deltaX,
      deltaY: (batch?.deltaY ?? 0) + deltaY,
      target,
      touch,
      scrolled: batch?.scrolled ?? false,
    };
    schedule();
  }

  // Listening on the window, in the bubble phase, runs after every listener
  // on the way up — so `defaultPrevented` is final: a gesture consumed on
  // purpose (graph zoom, canvas pan) is not a wasted one.
  function onWheel(event: WheelEvent): void {
    if (event.ctrlKey || event.defaultPrevented) return; // ctrlKey: pinch-zoom
    record(event.deltaX, event.deltaY, event.target, false);
  }

  function onScroll(event: Event): void {
    if (!batch) return;
    const scroller = event.target;
    if (
      scroller === document ||
      (scroller instanceof Node && scroller.contains(batch.target))
    ) {
      batch.scrolled = true;
    }
  }

  // A touch's end is dispatched to the element the touch began on, even once
  // that element has left the document — and then it never bubbles to the
  // window (a tap that closes the sheet it landed in). Missing it would hold
  // the band out, and `touching` true, until some later touch. So every
  // touch's target is watched for an end the window cannot see.
  const touchTargets = new Set<EventTarget>();

  function onDetachedTouchEnd(event: Event): void {
    if (event.target instanceof Node && event.target.isConnected) return; // the window sees it
    onTouchEnd(event as TouchEvent);
  }

  function unwatchTouchTargets(): void {
    for (const target of touchTargets) {
      target.removeEventListener("touchend", onDetachedTouchEnd);
      target.removeEventListener("touchcancel", onDetachedTouchEnd);
    }
    touchTargets.clear();
  }

  function onTouchStart(event: TouchEvent): void {
    const t = event.touches[0];
    if (!t) return;
    const target = event.target;
    if (target !== null && !touchTargets.has(target)) {
      touchTargets.add(target);
      target.addEventListener("touchend", onDetachedTouchEnd, {
        passive: true,
      });
      target.addEventListener("touchcancel", onDetachedTouchEnd, {
        passive: true,
      });
    }
    touchStarted(
      t.clientX,
      t.clientY,
      event.touches.length,
      event.defaultPrevented,
    );
  }

  function touchStarted(
    x: number,
    y: number,
    touches: number,
    prevented: boolean,
  ): void {
    if (touches > 1) {
      // A pinch is never a pull, even one already under way.
      ownership.multi();
      refresh.release(false);
    } else ownership.start(x, y, prevented);
    touching = true;
    touchX = x;
    touchY = y;
  }

  function onTouchMove(event: TouchEvent): void {
    const t = event.touches[0];
    if (!t) return;
    touchMoved(t.clientX, t.clientY, event.defaultPrevented, event.target);
  }

  function touchMoved(
    x: number,
    y: number,
    prevented: boolean,
    target: EventTarget | null,
  ): void {
    ownership.move(x, y, prevented, () => canPullFrom(target));
    if (prevented) return;
    // Finger up = content scrolls down: invert to match the wheel's sign.
    const deltaX = touchX - x;
    const deltaY = touchY - y;
    touchX = x;
    touchY = y;
    record(deltaX, deltaY, target, true);
  }

  function onTouchEnd(event: TouchEvent): void {
    if (event.touches.length > 0) return;
    unwatchTouchTargets();
    touchEnded(event.type === "touchend");
  }

  /** The last finger lifted (`lifted`) or the browser took the touch. */
  function touchEnded(lifted: boolean): void {
    ownership.end();
    // A cancelled touch (the browser took it) never refreshes.
    refresh.release(lifted);
    touching = false; // released → the band springs back from where it was held
    if (bounce) schedule();
  }

  // A gesture inside a frame is dispatched to the frame's document, never
  // here; a frame that does not scroll itself (a fitted mail body) chains
  // it to the page all the same, so it is wasted as any other is. The frame
  // reports it and it is judged on the frame element: the same chain a
  // gesture on the frame's box would have. A touch's place comes in screen
  // px (only its differences are read); nothing inside such a document can
  // cancel a gesture (its own scripts do not run).
  function onFrameInput(frame: Element, input: FrameInput): void {
    switch (input.kind) {
      case "wheel":
        record(input.deltaX, input.deltaY, frame, false);
        return;
      case "touchstart":
        touchStarted(input.x, input.y, input.touches, false);
        return;
      case "touchmove":
        touchMoved(input.x, input.y, false, frame);
        return;
      case "touchend":
      case "touchcancel":
        if (input.touches === 0) touchEnded(input.kind === "touchend");
        return;
      case "key":
        return;
    }
  }
  const stopFrameInput = listenForFrameInput(window, onFrameInput);

  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("scroll", onScroll, { capture: true, passive: true });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: true });
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("touchcancel", onTouchEnd, { passive: true });

  return () => {
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("touchend", onTouchEnd);
    window.removeEventListener("touchcancel", onTouchEnd);
    stopFrameInput();
    unwatchTouchTargets();
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    batch = null;
    endBounce();
    refresh.dispose();
  };
}

/**
 * Whether a touch starting on `start` and heading down may be our pull to
 * refresh. Only where a pull means "this list, from its top" — the app's
 * analog of the document scroller, a pane's scroll body:
 *
 * - the browser does not own the pull (the page does not scroll as a document);
 * - nothing on the chain keeps vertical drags (`touch-action`: a map, a canvas);
 * - the chain HAS a vertical scroll area (a full-bleed map, a fitted launcher
 *   grid has none: there is no list to pull), and none has room upward.
 */
function canPullFrom(start: EventTarget | null): boolean {
  if (!(start instanceof Element)) return false;
  if (browserOwnsPull()) return false;
  if (!touchMayPan(start, "y")) return false;
  let scrollArea = false;
  for (let node: Element | null = start; node; node = node.parentElement) {
    if (isVerticalScrollArea(node)) {
      scrollArea = true;
      break;
    }
  }
  return scrollArea && !hasRoomToScroll(start, "y", -1);
}

/**
 * Whether `node` is a vertical scroll area: it scrolls on y — really (its
 * content overflows), or by declaration alone when it does not also scroll on
 * x. CSS turns a `visible` axis into `auto` beside a scrolling one, so a
 * sideways strip (a chip row, `overflow-x-auto`) computes `overflow-y: auto`
 * too; with nothing to scroll down it is no list to pull.
 */
function isVerticalScrollArea(node: Element): boolean {
  if (!scrollsOn(node, "y")) return false;
  if (!scrollsOn(node, "x")) return true;
  return node instanceof HTMLElement && scrollRange(node, "y") > 0;
}

/**
 * Whether the browser runs its own pull to refresh for a pull past the top:
 * it does when the page scrolls as a document, never when the root clips
 * (the app's panes scroll their own boxes) nor in an installed app's window,
 * which has no browser chrome to refresh with.
 */
function browserOwnsPull(): boolean {
  if (window.matchMedia("(display-mode: standalone)").matches) return false;
  for (const el of [document.documentElement, document.body]) {
    const overflowY = getComputedStyle(el).overflowY;
    if (overflowY === "hidden" || overflowY === "clip") return false;
  }
  return true;
}

/**
 * Whether any scroller the gesture could chain through — `start` and its
 * ancestors — can still move in the gesture's direction on `axis`.
 */
function hasRoomToScroll(start: Element, axis: Axis, delta: number): boolean {
  for (let node: Element | null = start; node; node = node.parentElement) {
    if (!(node instanceof HTMLElement) || !scrollsOn(node, axis)) continue;
    const range = scrollRange(node, axis);
    if (range <= 0) continue;
    const at = Math.abs(axis === "y" ? node.scrollTop : node.scrollLeft);
    if (delta > 0 ? at < range - 1 : at > 1) return true;
  }
  return false;
}

/**
 * The surface a wasted gesture bounces: the nearest scroller on its chain that
 * really scrolls on the axis (one at its edge — the one the gesture ran out
 * of), else the nearest that could (its content fits), else the pane / main /
 * scrolling root around it.
 *
 * Range first, because overflow alone over-matches: a code block that scrolls
 * sideways computes `overflow-y: auto` too, and bouncing it would move only
 * the code inside its box while the page it sits in stays still.
 */
function pickSurface(start: Element, axis: Axis): Element {
  let fallback: Element | null = null;
  for (let node: Element | null = start; node; node = node.parentElement) {
    if (!scrollsOn(node, axis)) continue;
    if (node instanceof HTMLElement && scrollRange(node, axis) > 0) return node;
    fallback ??= node;
  }
  return (
    fallback ??
    start.closest("[data-pane-id]") ??
    document.querySelector("main") ??
    document.scrollingElement ??
    document.documentElement
  );
}
