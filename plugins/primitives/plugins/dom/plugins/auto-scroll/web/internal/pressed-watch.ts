import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";
import { listenForNavigation } from "../announce-navigation";
import { SCROLLER_ATTR, SCROLLER_FOLLOWS_ATTR } from "../scroller-marks";
import { PIN_HEAD_ATTR } from "../scroll-owner";
import { contentTopOf, pinHeadOf } from "./owner-sight";
import { afterPaint } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  listenForReaderInput,
  type ReaderInput,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/reader-input/web";
import {
  movedPastThreshold,
  peakMove,
  scrollerMoved,
  sameFrame,
  wasReveal,
  type PressFrame,
  type PressMove,
} from "./press-trace";

/**
 * The element the reader pressed moved in its scroller, with no scroll input
 * from them, before the motion the press started settled: what they acted on
 * did not stay where they acted on it. Carried as ELEMENTS (read by the
 * collector while they are live) plus the trace that explains the move.
 */
export interface PressedMovedFault {
  /** The `[data-scroller]` the press landed in. */
  scroller: HTMLElement;
  /** The element pressed (the press target, or its nearest HTML ancestor). */
  pressed: HTMLElement;
  /** Every frame that differed from the one before, from the press on
   *  (bounded by {@link MAX_FRAMES}). */
  frames: PressFrame[];
  /** The frames watched in all, recorded or not. */
  framesWatched: number;
  /** Frames past {@link MAX_FRAMES} that changed and were not recorded. */
  truncated: boolean;
  /** The furthest the element got from where the press found it. */
  peak: PressMove;
  /** Where it ended, relative to where the press found it. */
  finalBy: number;
  devicePixelRatio: number;
  /** ms after the press the pointer came up (null: still down). */
  releasedAt: number | null;
  /** `settled`: quiet for {@link SETTLE_MS} after the release. `capped`: the
   *  motion was still going at {@link MAX_MS}. */
  ended: "settled" | "capped";
}

/** Quiet this long after the release (and after the last change) is settled. */
const SETTLE_MS = 600;
/** A press is watched at most this long. */
const MAX_MS = 4000;
/** Recorded frames per press at most: 4 s of change at 60 Hz. */
const MAX_FRAMES = 240;
/** A pointer that travels this far while down is a drag (or a selection). */
const DRAG_PX = 6;

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The element's layout top in document terms: offsetTops summed, so no
 *  transform on it or an ancestor counts. */
function offsetsTop(el: HTMLElement): number {
  let y = 0;
  for (let n: Element | null = el; n instanceof HTMLElement; n = n.offsetParent)
    y += n.offsetTop;
  return y;
}

/** The last element of `el`'s offsetParent chain: what its offsets are from. */
function offsetRoot(el: HTMLElement): Element {
  let n: Element = el;
  while (n instanceof HTMLElement && n.offsetParent) n = n.offsetParent;
  return n;
}

/**
 * The element the pressed one is measured from: the scroller's first child
 * that is content (not a `holdScrollRoom` marker). It sits at the top of the
 * content, which no layout change moves, so its offsets cancel whatever the
 * engine counts between it and the root — the scroller's own scroll offset
 * included (Blink leaves it out of an offsetTop crossing a non-positioned
 * scroller; another engine need not).
 */
function contentRef(scroller: HTMLElement): HTMLElement | null {
  for (const child of scroller.children)
    if (child instanceof HTMLElement && !child.hasAttribute("data-scroll-room"))
      return child;
  return null;
}

function htmlElementOf(target: EventTarget | null): HTMLElement | null {
  for (
    let n: Element | null = target instanceof Element ? target : null;
    n;
    n = n.parentElement
  )
    if (n instanceof HTMLElement) return n;
  return null;
}

interface Watch {
  /** The pointer came up. */
  release(): void;
  /** The pointer is still down. */
  held(): boolean;
  /** Stop without judging: the move, if any, was not the press's fault. */
  stop(): void;
}

function sample(
  scroller: HTMLElement,
  pressed: HTMLElement,
  t0: number,
  ref: HTMLElement,
): PressFrame {
  const box = scroller.getBoundingClientRect();
  const scrollTop = scroller.scrollTop;
  return {
    t: round(performance.now() - t0),
    top: round(offsetsTop(pressed) - offsetsTop(ref) - scrollTop),
    visualTop: round(pressed.getBoundingClientRect().top - box.top),
    scrollTop: round(scrollTop),
    scrollHeight: scroller.scrollHeight,
    clientHeight: scroller.clientHeight,
    height: round(box.height),
    room: scroller.firstElementChild?.hasAttribute("data-scroll-room") ?? false,
    overflowAnchor: scroller.style.overflowAnchor,
  };
}

function startWatch(
  e: PointerEvent,
  emit: (fault: PressedMovedFault) => void,
  done: () => void,
): Watch | null {
  const target = htmlElementOf(e.target);
  if (target === null) return null;
  const pressed: HTMLElement = target;
  const found = pressed.closest<HTMLElement>(`[${SCROLLER_ATTR}]`);
  // Outside every scroller, or on the scroller itself (its scrollbar: that
  // press IS a scroll).
  if (found === null || found === pressed) return null;
  const scroller: HTMLElement = found;
  // A link asks for a navigation: whatever it moves, it moves on purpose.
  if (pressed.closest("a[href]")) return null;
  // A follower at its end follows it: content arriving moves what is on
  // screen up, as it should.
  if (
    scroller.hasAttribute(SCROLLER_FOLLOWS_ATTR) &&
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 2
  )
    return null;
  const ref = contentRef(scroller);
  if (ref === null) return null;
  // Offsets from different roots (a `position: fixed` ancestor inside the
  // scroller: its offsets are the viewport's) say nothing about the scroller.
  if (offsetRoot(pressed) !== offsetRoot(ref)) return null;

  const t0 = performance.now();
  const href = location.href;
  const width = scroller.getBoundingClientRect().width;
  const dpr = devicePixelRatio;
  const first = sample(scroller, pressed, t0, ref);
  const frames: PressFrame[] = [first];
  let last = first;
  let peak: PressMove = { by: 0, at: 0 };
  let lastChange = 0;
  let releasedAt: number | null = null;
  let watched = 1;
  let truncated = false;
  const pressBox = pressed.getBoundingClientRect();
  // Clipped at the press: the element itself, or the head it pins with
  // (`PIN_HEAD_ATTR`, a `PinnedFold` head: an opened Mail message's header)
  // starting above the scroller's content edge. Such a head comes down to
  // where it pins, once (the scroll owner's rule): a pinned head cannot sit
  // above that edge, so the element in it moves by however much of the head
  // was above it — the head's own top inset when the element itself was
  // flush with the edge (Mail: 12 px).
  // Only that step is excused: a move past how far the head was above the
  // edge is still judged.
  const head = pinHeadOf(pressed, scroller, PIN_HEAD_ATTR);
  const headAbove =
    head === null
      ? 0
      : scroller.getBoundingClientRect().top +
        scroller.clientTop +
        contentTopOf(scroller) -
        head.getBoundingClientRect().top;
  const selfClipped =
    first.visualTop < 0 || first.visualTop + pressBox.height > first.height;
  const clippedAtPress = selfClipped || headAbove > 0.5;
  const x0 = e.clientX;
  const y0 = e.clientY;

  let frame: number | null = null;
  let cancelRead: (() => void) | null = null;
  let over = false;
  const unlistenNav = listenForNavigation(scroller, () => stop());
  const onMove = (m: PointerEvent) => {
    if (releasedAt !== null || !m.isPrimary) return;
    if (Math.hypot(m.clientX - x0, m.clientY - y0) > DRAG_PX) stop();
  };
  const onStop = () => stop();
  const opts = { capture: true, passive: true } as const;
  addEventListener("pointermove", onMove, opts);
  addEventListener("dragstart", onStop, opts);
  addEventListener("visibilitychange", onStop, opts);

  function stop(): void {
    if (over) return;
    over = true;
    if (frame !== null) cancelAnimationFrame(frame);
    cancelRead?.();
    unlistenNav();
    removeEventListener("pointermove", onMove, opts);
    removeEventListener("dragstart", onStop, opts);
    removeEventListener("visibilitychange", onStop, opts);
    done();
  }

  function judge(ended: PressedMovedFault["ended"]): void {
    stop();
    if (!movedPastThreshold(peak) || !scrollerMoved(frames)) return;
    const withinPinStep =
      selfClipped ||
      (Math.abs(peak.by) <= headAbove + 1 &&
        Math.abs(last.top - first.top) <= headAbove + 1);
    if (
      withinPinStep &&
      wasReveal(clippedAtPress, {
        visualTop: last.visualTop,
        elementHeight: pressed.getBoundingClientRect().height,
        viewHeight: last.height,
      })
    )
      return;
    emit({
      scroller,
      pressed,
      frames,
      framesWatched: watched,
      truncated,
      peak,
      finalBy: round(last.top - first.top),
      devicePixelRatio: dpr,
      releasedAt,
      ended,
    });
  }

  // Each frame is read as painted (`afterPaint`, a task after the frame's
  // rendering step): a read in the frame callback itself forced the frame's
  // layout early (measured ~200 µs a frame where the reads alone cost 17),
  // and one in the after-layout phase ran before that phase's writes — a
  // scroll owner's correction — so it judged states never painted (a Mail
  // header "moved −57 px" that was painted still, task-1797374169-4kx109).
  // The frame callback only keeps one frame coming after another.
  const read = () => {
    cancelRead = null;
    if (over) return;
    // The pressed element left (a Done row, a closed popover's item), or
    // went inert under a modal: its move is its leaving.
    if (
      !pressed.isConnected ||
      !scroller.isConnected ||
      !generatesBox(pressed) ||
      pressed.closest("[inert]")
    )
      return stop();
    // A navigation, a resize or a zoom moves content for reasons of its own.
    if (
      location.href !== href ||
      Math.abs(scroller.getBoundingClientRect().width - width) >= 0.5 ||
      devicePixelRatio !== dpr
    )
      return stop();
    // The content was swapped wholesale (its first child replaced): the
    // element is no longer measured from the same place.
    if (contentRef(scroller) !== ref) return stop();
    watched++;
    const now = sample(scroller, pressed, t0, ref);
    if (!sameFrame(now, last)) {
      lastChange = now.t;
      peak = peakMove(first, peak, now);
      if (frames.length < MAX_FRAMES) frames.push(now);
      else truncated = true;
      last = now;
    }
    if (now.t >= MAX_MS) return judge("capped");
    if (
      releasedAt !== null &&
      now.t - Math.max(lastChange, releasedAt) >= SETTLE_MS
    )
      return judge("settled");
    frame = requestAnimationFrame(step);
  };
  const step = () => {
    frame = null;
    if (over) return;
    cancelRead = afterPaint(read);
  };
  frame = requestAnimationFrame(step);

  return {
    held: () => releasedAt === null,
    release() {
      if (releasedAt === null) releasedAt = round(performance.now() - t0);
    },
    stop,
  };
}

/**
 * Watch every press inside a scroller until the motion it started settles,
 * and hand `emit` a fault when the pressed element moved in its scroller with
 * no scroll input from the reader. One press is watched at a time: a new
 * press ends the last watch unjudged.
 *
 * Judged only when the scroller's offset changed while watched
 * (`scrollerMoved`): content reflowing above the element with the offset
 * still is a disclosure's own layout, not a scroller's move.
 *
 * Not a fault, so never judged: the reader scrolling (wheel, touch, a scroll
 * key, find), a drag, the element leaving or going inert, a navigation (a
 * link pressed, the URL changing, `announceNavigation` on the scroller), the
 * scroller's width or the zoom changing, a follower at its end, and a press
 * on a clipped element that ends fully in view (the browser revealing what
 * the press focused, or a pin head partly above the scroller's content edge
 * coming down to where it pins). A popover opening moves nothing in the scroller, and
 * the top is measured in it, so a scroller that moves as a whole (a popover
 * repositioning) does not count.
 */
export function installPressedWatch(
  emit: (fault: PressedMovedFault) => void,
): () => void {
  let current: Watch | null = null;
  const onPointerDown = (e: PointerEvent) => {
    current?.stop();
    current = null;
    if (!e.isPrimary || e.button !== 0) return;
    const watch: Watch | null = startWatch(e, emit, () => {
      if (current === watch) current = null;
    });
    current = watch;
  };
  const onReaderInput = (input: ReaderInput) => {
    if (current === null) return;
    // A press is handled above (it starts the next watch).
    if (input === "press") return;
    if (input === "release") current.release();
    // A tap's own touchstart comes right after its pointerdown: a gesture
    // while the pointer is still down is that tap, or a pan the browser
    // takes over (it cancels the pointer first, so the pan's moves arrive
    // after the release) — a move of the pointer while down is a drag.
    else if (input === "gesture" && current.held()) return;
    else current.stop();
  };
  const opts = { capture: true, passive: true } as const;
  addEventListener("pointerdown", onPointerDown, opts);
  const unlisten = listenForReaderInput(document, onReaderInput);
  return () => {
    current?.stop();
    removeEventListener("pointerdown", onPointerDown, opts);
    unlisten();
  };
}
