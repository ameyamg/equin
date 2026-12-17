import { useEffect } from "react";
import { defineScriptState } from "@plugins/primitives/plugins/css/plugins/script-state/core";

/**
 * Whether the user is driving the page with the pointer or navigating it with
 * the keyboard, and what the focus rings read of it.
 *
 * `:focus-visible` alone is not enough. Chrome marks focus visible whenever the
 * last input was ANY key, so a popover opened with a click and closed with
 * Escape (or a submit shortcut) hands focus back to its trigger with a ring
 * the user never navigated to. Here only a NAVIGATION key — one that moves
 * focus or a highlight — flips the page back to keyboard; Escape, Enter and
 * typing do not, nor do the arrow / Home / End / Page keys inside a text
 * field, where they move the caret. A pointer press flips it to pointer.
 *
 * Two marks, for two readers:
 *
 * - `data-input-modality="pointer"` on `<html>` (absent = keyboard) — the
 *   page's state, for script (`isPointerModality`). Declared script-only
 *   (`defineScriptState`), so `script-state:no-stylesheet-reads` rejects any
 *   stylesheet selector naming it.
 * - `data-pointer-focus` on the ONE focused element, while the page is in
 *   pointer modality — what the base focus ring and the `focus-ring`
 *   utilities in `app.css` read (`:focus-visible:where(:not([data-pointer-focus]))`). Only the focused
 *   element can be `:focus-visible`, so it is the only element whose ring the
 *   modality can change.
 *
 * Why not one mark on `<html>`: a rule reading an attribute of the root makes
 * Chrome restyle every element that rule could match on each change of it —
 * every `focus-ring` host in the document, ~7,000 with four Sonata windows open
 * — on the page's first pointer press and on every Tab ⇄ click flip after it.
 * Marking the focused element restyles that element (and the `:has()` ring
 * hosts above it) alone. Measured by `ui-kit/e2e/input-modality-flip-cost.ts`.
 */
export function InputModalityTracker() {
  useEffect(() => trackInputModality(document), []);
  return null;
}

/**
 * Track the input modality of `doc` — the page's own (`InputModalityTracker`),
 * or another document the page draws into: a Document Picture-in-Picture
 * window, whose focus and input the page's listeners never see. Returns the
 * disposer.
 */
export function trackInputModality(doc: Document): () => void {
  const root = doc.documentElement;
  let marked: Element | null = null;
  /** Move the pointer-focus mark to where it belongs now. */
  const sync = () => {
    const target = MODALITY.read(root) === POINTER ? focusedElement(doc) : null;
    if (target === marked) return;
    marked?.removeAttribute(POINTER_FOCUS_ATTR);
    target?.setAttribute(POINTER_FOCUS_ATTR, "");
    marked = target;
  };
  const onPointer = () => {
    MODALITY.write(root, POINTER);
    sync();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!NAVIGATION_KEYS.has(e.key)) return;
    // In a text field these keys move the caret, not the focus: the user is
    // still typing where they clicked, and a ring over the field would cover
    // the very caret they are moving. Tab still leaves the field.
    if (e.key !== "Tab" && movesCaret(e.target)) return;
    MODALITY.write(root, undefined);
    sync();
  };
  // Focus left an element (blurred, or removed with focus inside it): drop
  // the mark, so it holds no detached node. A move fires focusin next.
  const onFocusOut = () => {
    marked?.removeAttribute(POINTER_FOCUS_ATTR);
    marked = null;
  };
  doc.addEventListener("pointerdown", onPointer, true);
  // Observes every keystroke to tell navigation from pointer use; handles none.
  doc.addEventListener("keydown", onKey, true);
  // Focus moved (a click, a popup handing focus back, a script): the mark
  // follows it — before the frame is styled, as focusin fires synchronously.
  doc.addEventListener("focusin", sync, true);
  doc.addEventListener("focusout", onFocusOut, true);
  return () => {
    doc.removeEventListener("pointerdown", onPointer, true);
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("focusin", sync, true);
    doc.removeEventListener("focusout", onFocusOut, true);
    marked?.removeAttribute(POINTER_FOCUS_ATTR);
    MODALITY.write(root, undefined);
  };
}

/**
 * The focused element, through open shadow roots; null when none is. The
 * innermost one: a ring host whose own shadow root holds the focus is not
 * marked (no ring host has a shadow root today).
 */
function focusedElement(doc: Document): Element | null {
  let el = doc.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el === null || el === doc.body ? null : el;
}

const NAVIGATION_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/** Input types whose arrow / Home / End keys move a text caret. */
const CARET_INPUT_TYPES = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "number",
]);

/** Whether a key on `target` moves a text caret (a text field, editable content). */
function movesCaret(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.tagName === "TEXTAREA") return true;
  if (target.tagName === "INPUT")
    return CARET_INPUT_TYPES.has((target as HTMLInputElement).type);
  return (
    target.closest(
      '[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
    ) !== null
  );
}

/** The page's modality on `<html>`: "pointer", absent for keyboard. Script-only. */
const MODALITY = defineScriptState("data-input-modality");
const POINTER = "pointer";
/** Read by the base focus ring and the `focus-ring*` utilities in `app.css` — keep them in step. */
const POINTER_FOCUS_ATTR = "data-pointer-focus";

/**
 * Whether the user last drove `doc` with the pointer (as stamped by
 * `InputModalityTracker`) — e.g. a button focused by a click, which a key
 * should not treat as one the user navigated to.
 */
export function isPointerModality(doc: Document): boolean {
  return MODALITY.read(doc.documentElement) === POINTER;
}

/** What a key activates natively on the element focus is on. */
const ACTIVATED_BY: readonly { selector: string; keys: ReadonlySet<string> }[] =
  [
    {
      selector: "button, [role=button], [role=switch], summary",
      keys: new Set([" ", "Enter"]),
    },
    { selector: "a[href]", keys: new Set(["Enter"]) },
  ];

/**
 * Whether this key press activates the control the user reached by
 * keyboard: Space or Enter on a button (`role=button`, `role=switch`, a
 * `<summary>`), Enter on a link. A plain-key shortcut on that key must yield
 * there — firing too would act twice, or, since the shortcut manager
 * prevents the key's default, act INSTEAD of the button (a Send in a side
 * pane answering a flashcard). A control merely left focused by a click does
 * not claim the key: the user is not on it, so Space still plays the video
 * the click opened. `targetClaimsKey` (shortcuts) answers the text-field half;
 * this is the keyboard-modality half, which only ui-kit can read.
 */
export function keyActivatesFocusedControl(event: KeyboardEvent): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target === null || isPointerModality(target.ownerDocument)) return false;
  return ACTIVATED_BY.some(
    (a) => a.keys.has(event.key) && target.closest(a.selector) !== null,
  );
}
