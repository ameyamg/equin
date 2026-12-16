/**
 * What the reader did that may scroll a scroller:
 *
 * - `gesture` — wheel, touchstart or touchmove inside the scope;
 * - `press` — pointerdown inside the scope, any button. A scrollbar drag's
 *   target is the scroller itself, and middle-click autoscroll and drag-select
 *   autoscroll start with one too;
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
  "gesture" | "press" | "release" | "key" | "find" | "edit";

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

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement)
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
  let pressed = false;
  const onGesture = (e: Event) => onInput("gesture", e);
  const onPress = (e: Event) => {
    pressed = true;
    onInput("press", e);
  };
  const onRelease = (e: Event) => {
    if (!pressed) return;
    pressed = false;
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
  scope.addEventListener("pointerdown", onPress, capture);
  scope.addEventListener("beforeinput", onBeforeInput, capture);
  window.addEventListener("pointerup", onRelease, capture);
  window.addEventListener("pointercancel", onRelease, capture);
  // eslint-disable-next-line shortcuts/no-window-key-listener -- observes, never handles: the browser performs the scroll (a scroll key) or the find (⌘F) and nothing is prevented; a scroll key counts only when focus is in the scope or on the body, and find-in-page is page-wide by nature
  window.addEventListener("keydown", onKeyDown, capture);
  return () => {
    for (const type of GESTURES)
      scope.removeEventListener(type, onGesture, capture);
    scope.removeEventListener("pointerdown", onPress, capture);
    scope.removeEventListener("beforeinput", onBeforeInput, capture);
    window.removeEventListener("pointerup", onRelease, capture);
    window.removeEventListener("pointercancel", onRelease, capture);
    window.removeEventListener("keydown", onKeyDown, capture);
  };
}
