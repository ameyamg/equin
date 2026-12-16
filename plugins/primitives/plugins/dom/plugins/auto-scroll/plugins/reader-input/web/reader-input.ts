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
 * a press is held or within {@link READER_SETTLE_MS} of input. Programmatic
 * navigation is not input: the sanctioned scroll funnels announce it
 * (`announceNavigation`).
 */
export type ReaderInput =
  "gesture" | "press" | "release" | "key" | "find" | "edit";

/**
 * How long after the reader's last input (or their last scroll, which keeps
 * a gesture's momentum theirs) a scroll still counts as the reader's.
 */
export const READER_SETTLE_MS = 150;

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
