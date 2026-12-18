import { DRAG_ACTIVATION } from "@plugins/primitives/plugins/dom/plugins/gestures/core";

/**
 * What the reader did that may scroll a scroller:
 *
 * - `gesture` — wheel, touchstart or touchmove inside the scope, or input
 *   inside a frame of the scope ({@link announceFrameInput});
 * - `press` — pointerdown inside the scope, any button. A scrollbar drag's
 *   target is the scroller itself, and middle-click autoscroll and drag-select
 *   autoscroll start with one too;
 * - `drag` — the pointer of a held `press` moved past {@link DRAG_PX}, or
 *   left the scope's box (a selection dragged just past the scroller's edge
 *   autoscrolls inside the slop): from here a press on content can scroll
 *   (drag-select autoscroll). A press on
 *   content that never drags scrolls nothing ({@link pressCanScroll});
 * - `release` — the pointerup / pointercancel that ends a `press`: a press
 *   held still (a paused scrollbar drag) is still the reader's;
 * - `key` — a scroll key (arrows, PageUp/PageDown, Home, End, Space) not typed
 *   into an editable, with focus inside the scope or on the body (the browser
 *   then scrolls the scroller under the last click);
 * - `find` — ⌘F / Ctrl+F anywhere: find-in-page scrolls to its match, and the
 *   find bar's own keys never reach the page, so this is the only sign of it;
 * - `edit` — a keydown or beforeinput whose target is an editable inside the
 *   scope (typing, deleting, pasting, moving the caret): the reader working
 *   there. NOT a scroll: the browser keeps the caret in view on its own, so
 *   only a mechanism that would move the offset under the reader (a pending
 *   restore) acts on it; the follower, the resize anchor and the fragment
 *   hold ignore it.
 *
 * Input moves nothing by itself: a click with no scroll after it changes
 * nothing. A consumer judges a SCROLL by it — a scroll is the reader's while
 * a press is held or while a {@link createReaderWindow} the input armed is
 * open. Programmatic navigation is not input: the sanctioned scroll funnels
 * announce it (`announceNavigation`).
 */
export type ReaderInput =
  "gesture" | "press" | "drag" | "release" | "key" | "find" | "edit";

/**
 * How far a held press's pointer moves before it is a `drag`, in CSS px: the
 * distance at which every drag in the app picks its item up (gestures'
 * `DRAG_ACTIVATION.pointer`), never a number of its own. With a larger one, an
 * item already following the pointer was still, to a listener here, a press
 * held on it: the scroll owner kept the pressed row where it was while the
 * drag moved it, and the list scrolled under a row dragged 5 px.
 */
export const DRAG_PX = DRAG_ACTIVATION.pointer.distance;

/**
 * Whether a press can scroll `scope` by itself, before any drag: its target
 * is the scroller itself (its scrollbar: a scrollbar drag moves the offset
 * with the pointer still inside the press's own slop), or it is not the
 * primary button (middle-click autoscroll). A primary press on content
 * scrolls nothing until it drags: a click on a row while content streams
 * must not make the browser's own scrolls meanwhile (a clamp as the content
 * at the end shrank) the reader's (task-1797403812-hux9fg). Pure.
 */
export function pressCanScroll(
  scope: Element | Document,
  e: Pick<PointerEvent, "target" | "button">,
): boolean {
  return e.target === scope || e.button !== 0;
}

/**
 * How long after the reader's last input (or their last scroll, which keeps
 * a gesture's momentum theirs) a scroll still counts as the reader's — at
 * least: a {@link createReaderWindow} closes only at a rendering update
 * past it, never between an input and the frame that delivers its scroll.
 */
export const READER_SETTLE_MS = 150;

/**
 * Whether a scroll event now is the reader's: open from the reader's input
 * (or their own scroll, `arm`) until {@link READER_SETTLE_MS} has passed AND
 * a rendering update has run after that with no new `arm` — then
 * `onClose` runs, once per opening.
 *
 * Why a frame, not the clock alone: a scroll event is dispatched at the
 * rendering update after the scroll, and that update can come long after the
 * input. WebKit handles a wheel event with the scroll already applied and
 * fires its `scroll` event at the next rendering update — 300–400 ms later in
 * a throttled WebKit, or after any long task in Safari; a window of
 * 150 ms closed first, and the scroll owner wrote the reader's own scroll
 * back, every notch (task-1797374219-g6rkgs). The close is checked in an
 * animation-frame callback, and a rendering update dispatches its scroll
 * events BEFORE its animation-frame callbacks: the late frame's scroll event
 * re-arms the window before the check sees it, however late that frame is.
 *
 * `READER_SETTLE_MS` stays the lower bound: momentum and a settle are judged
 * by it, never the gap between an input and its own scroll event. A hidden
 * page runs no rendering update: the window stays open until it shows.
 */
export interface ReaderWindow {
  /** The reader acted, or scrolled: open, or kept open. */
  arm(): void;
  /** Whether a scroll event now is the reader's. */
  readonly open: boolean;
  /**
   * Schedules the close as `arm` does without opening it: `onClose` runs
   * after the next rendering update past READER_SETTLE_MS (a press released,
   * a navigation announced — the moment to settle, not reader scrolling).
   */
  settle(): void;
  /** Closes it now: its timer and frame stop, `onClose` does not run. */
  reset(): void;
}

export function createReaderWindow(onClose?: () => void): ReaderWindow {
  let open = false;
  /** Bumped by every `arm`: a close check started before one stands down. */
  let armed = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    if (frame !== null) cancelAnimationFrame(frame);
    timer = null;
    frame = null;
  };
  const schedule = () => {
    armed++;
    cancel();
    const at = armed;
    timer = setTimeout(() => {
      timer = null;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (at !== armed) return;
        open = false;
        onClose?.();
      });
    }, READER_SETTLE_MS);
  };
  return {
    arm() {
      open = true;
      schedule();
    },
    settle: schedule,
    get open() {
      return open;
    },
    reset() {
      armed++;
      cancel();
      open = false;
    },
  };
}

const SCROLL_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

const GESTURES = ["wheel", "touchstart", "touchmove"] as const;

/**
 * What the reader did inside a frame's document, as the frame reports it:
 *
 * - `wheel` — its deltas in CSS px (the wheel event's own sign);
 * - `touchstart` / `touchmove` — the first finger's place in SCREEN px (the
 *   frame's own client coordinates move with the page as it scrolls under a
 *   finger, so their differences say nothing) and how many fingers are down;
 * - `touchend` / `touchcancel` — how many fingers are still down;
 * - `key` — a scroll key pressed with the focus inside.
 */
export type FrameInput =
  | { kind: "wheel"; deltaX: number; deltaY: number }
  | { kind: "touchstart" | "touchmove"; x: number; y: number; touches: number }
  | { kind: "touchend" | "touchcancel"; touches: number }
  | { kind: "key" };

/**
 * Fired (bubbling) on a frame element when the reader scrolled, touched or
 * pressed a scroll key INSIDE its document: input there is dispatched to the
 * frame's document alone, never to this one, while the scroll it makes
 * chains out to the scroller around the frame.
 */
const FRAME_INPUT_EVENT = "equin-reader-input-in-frame";

/**
 * The reader acted inside `frame`'s document (the frame primitive calls it
 * when the document says so). Every scope around the frame hears a `gesture`
 * ({@link listenForReaderInput}), and whoever needs the gesture itself — the
 * wasted-scroll bounce — hears the input ({@link listenForFrameInput}). It
 * arrives as a message, after the fact — for the pointer and the keyboard
 * {@link inputUnheardIn} answers at the scroll itself; this is the only sign
 * of a touch, which starts well before its scroll does.
 */
export function announceFrameInput(frame: Element, input: FrameInput): void {
  frame.dispatchEvent(
    new CustomEvent<FrameInput>(FRAME_INPUT_EVENT, {
      bubbles: true,
      detail: input,
    }),
  );
}

/**
 * Calls `onInput` for every input announced from inside a frame under
 * `scope` ({@link announceFrameInput}), with the frame element it happened
 * in — where the gesture is, for this document. Returns the unlisten.
 */
export function listenForFrameInput(
  scope: Element | Document | Window,
  onInput: (frame: Element, input: FrameInput) => void,
): () => void {
  const on = (e: Event) => {
    if (e instanceof CustomEvent && e.target instanceof Element)
      onInput(e.target, (e as CustomEvent<FrameInput>).detail);
  };
  scope.addEventListener(FRAME_INPUT_EVENT, on, { passive: true });
  return () => scope.removeEventListener(FRAME_INPUT_EVENT, on);
}

/**
 * Whether the reader's input now goes where this document cannot hear it: a
 * frame inside `scope` is under the pointer (wheel) or holds the focus
 * (scroll keys). A frame's document gets those events, not this one, and a
 * frame that does not scroll itself (a fitted mail body) chains every one of
 * them to the scroller around it — so a scroll of `scope` meanwhile may be
 * the reader's with no input seen. Read from this document's own state, at
 * the scroll: no message from the frame could arrive in time for the first
 * notch. Mail's thread, a body filling the pane: every wheel notch was
 * nobody's and the scroll owner wrote it back (task-1797527454-mppq2r).
 */
export function inputUnheardIn(scope: Element): boolean {
  const active = scope.ownerDocument.activeElement;
  if (active instanceof HTMLIFrameElement && scope.contains(active))
    return true;
  return scope.querySelector("iframe:hover") !== null;
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement)
  );
}

/** Whether the pointer is outside an element scope's box (a document has none). */
function outside(
  scope: Element | Document,
  e: Pick<PointerEvent, "clientX" | "clientY">,
): boolean {
  if (scope instanceof Document) return false;
  const r = scope.getBoundingClientRect();
  return (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  );
}

/** Which reader input `e` is for `scope`, or null when it is none. Pure. */
function classifyKey(
  scope: Element | Document,
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "target">,
): ReaderInput | null {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") return "find";
  const target = e.target;
  if (isEditable(target))
    return target instanceof Node && scope.contains(target) ? "edit" : null;
  if (!SCROLL_KEYS.has(e.key)) return null;
  const ownerBody =
    scope instanceof Document ? scope.body : scope.ownerDocument.body;
  if (
    target === ownerBody ||
    (target instanceof Node && scope.contains(target))
  )
    return "key";
  return null;
}

/**
 * Calls `onInput` for every reader input on `scope` (an element — a scroller,
 * or a box of scrollers — or the whole document), with the event that was it
 * (the scroll owner reads a press's target: what the reader acted on).
 * Listeners observe only, in the capture phase so a handler stopping
 * propagation cannot hide input, and prevent nothing. Returns the unlisten.
 */
export function listenForReaderInput(
  scope: Element | Document,
  onInput: (input: ReaderInput, event: Event) => void,
): () => void {
  /** The held press's start, until it drags (then null) or is released. */
  let pressed: { x: number; y: number } | null = null;
  let held = false;
  const onGesture = (e: Event) => onInput("gesture", e);
  const onPress = (e: Event) => {
    held = true;
    // Every pointerdown is a PointerEvent (a MouseEvent); the scope's
    // listener is typed for any element or document.
    pressed = e instanceof MouseEvent ? { x: e.clientX, y: e.clientY } : null;
    onInput("press", e);
  };
  const onMove = (e: PointerEvent) => {
    if (pressed === null) return;
    if (
      Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= DRAG_PX &&
      !outside(scope, e)
    )
      return;
    pressed = null;
    onInput("drag", e);
  };
  const onRelease = (e: Event) => {
    if (!held) return;
    held = false;
    pressed = null;
    onInput("release", e);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const input = classifyKey(scope, e);
    if (input !== null) onInput(input, e);
  };
  // An edit no key announces (a paste from the menu, dictation, a drop):
  // fires before the content changes, inside the scope only.
  const onBeforeInput = (e: Event) => {
    if (isEditable(e.target)) onInput("edit", e);
  };
  const capture = { capture: true, passive: true } as const;
  for (const type of GESTURES) scope.addEventListener(type, onGesture, capture);
  // A finger lifting inside a frame is no gesture; the rest may scroll.
  const onFrameInput = (e: Event) => {
    const kind = (e as CustomEvent<FrameInput>).detail.kind;
    if (kind !== "touchend" && kind !== "touchcancel") onInput("gesture", e);
  };
  scope.addEventListener(FRAME_INPUT_EVENT, onFrameInput, capture);
  scope.addEventListener("pointerdown", onPress, capture);
  scope.addEventListener("beforeinput", onBeforeInput, capture);
  window.addEventListener("pointermove", onMove, capture);
  window.addEventListener("pointerup", onRelease, capture);
  window.addEventListener("pointercancel", onRelease, capture);
  // eslint-disable-next-line shortcuts/no-window-key-listener -- observes, never handles: the browser performs the scroll (a scroll key) or the find (⌘F) and nothing is prevented; a scroll key counts only when focus is in the scope or on the body, and find-in-page is page-wide by nature
  window.addEventListener("keydown", onKeyDown, capture);
  return () => {
    for (const type of GESTURES)
      scope.removeEventListener(type, onGesture, capture);
    scope.removeEventListener(FRAME_INPUT_EVENT, onFrameInput, capture);
    scope.removeEventListener("pointerdown", onPress, capture);
    scope.removeEventListener("beforeinput", onBeforeInput, capture);
    window.removeEventListener("pointermove", onMove, capture);
    window.removeEventListener("pointerup", onRelease, capture);
    window.removeEventListener("pointercancel", onRelease, capture);
    window.removeEventListener("keydown", onKeyDown, capture);
  };
}
