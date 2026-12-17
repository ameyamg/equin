import type { ReactNode } from "react";

/**
 * The mark that makes an element a select scope: Ctrl/Cmd+A selects only its
 * subtree while the user is inside it. A mark, not a focusable box: the
 * scope never takes the focus (see {@link scopeAt}).
 */
export const SELECT_SCOPE_ATTR = "data-select-scope";

/**
 * Native editable controls own Ctrl+A — they have their own select-all that
 * scopes to the field's content. A scope only governs "loose" non-editable
 * content (code blocks, text rows), so it defers when the keystroke lands in
 * an editable element.
 */
function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable
  );
}

/**
 * The scope Ctrl/Cmd+A selects in: the innermost one around where the user
 * is (`place` — the key's target, or the element last pressed inside it: a
 * click on text that takes no focus leaves the focus on the body), or `null`
 * — none there, or the key lands in a text field, which selects its own text.
 *
 * Why the scope holds no focus: the browser scrolls by keyboard from the
 * focused box upward, and a click focuses the nearest focusable box around
 * what was clicked. A scope that was focusable (`tabIndex={-1}`, until
 * 2026-12-17) took that click, so the scrollers inside it never scrolled by
 * keyboard; and a press on a list's scrollbar moved the focus to it off the
 * search input beside the list. With nothing focusable around it, a click
 * leaves the focus on the body, and the browser scrolls the scroller under
 * the last click — sideways ones and raw ones included (measured in Chrome).
 */
export function scopeAt(
  event: KeyboardEvent,
  place: Node | null,
): Element | null {
  if (isEditableTarget(event.target)) return null;
  const from =
    place instanceof Element ? place : (place?.parentElement ?? null);
  return from?.closest(`[${SELECT_SCOPE_ATTR}]`) ?? null;
}

/** Selects everything inside `scope`, replacing the selection. */
export function selectAllIn(scope: Element): void {
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(scope);
  sel.addRange(range);
}

/**
 * Spreadable mark so any element can BE a select scope without an extra
 * wrapper div: `<div {...selectScopeProps}>`. It adds no `tabIndex` and no
 * handler — the page's one Ctrl/Cmd+A shortcut finds the scope.
 */
export const selectScopeProps = { [SELECT_SCOPE_ATTR]: "" } as const;

/**
 * Wrapper element that scopes Ctrl+A to its subtree. `fill` (default `true`)
 * keeps `h-full` for layout callers like pane-chrome; pass `fill={false}` for
 * in-flow surfaces (overlays, toasts) that must not stretch.
 */
export function ContentScope({
  children,
  fill = true,
}: {
  children: ReactNode;
  fill?: boolean;
}) {
  return (
    <div {...selectScopeProps} className={fill ? "h-full" : undefined}>
      {children}
    </div>
  );
}
