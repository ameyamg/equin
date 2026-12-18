import {
  SCROLL_UNOWNED_ATTR,
  type UnownedScroller,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/owned-mark/core";
import { useLayoutEffect } from "react";
import { ownerOfScroller } from "./scroll-owner";

/**
 * Declare `el`, a vertical scroller, NOT owned by the scroll owner, for a
 * reason from the closed set (`UNOWNED_REASONS`). It stamps
 * `data-scroll-unowned="<why>"` until the returned undo runs; the owner
 * refuses to own a scroller carrying it, and `./equin check
 * auto-scroll:unowned-listed` holds every declaration to the list in
 * auto-scroll's CLAUDE.md ("Declared unowned scrollers"). Write `why` as a
 * literal at the call site: the check reads it there.
 *
 * Owning is the rule; this is the one way out, and it is never silent.
 */
export function unownedScroller(
  el: HTMLElement,
  decl: UnownedScroller,
): () => void {
  return stampUnowned(el, decl);
}

/** The stamp both declarations share (the check lists their callers only). */
function stampUnowned(el: HTMLElement, decl: UnownedScroller): () => void {
  if (ownerOfScroller(el) !== undefined)
    throw new Error(
      "unownedScroller: this scroller is owned by the scroll owner — own it or declare it, not both",
    );
  if (el.hasAttribute(SCROLL_UNOWNED_ATTR))
    throw new Error(
      `unownedScroller: this scroller is already declared unowned (${el.getAttribute(SCROLL_UNOWNED_ATTR)})`,
    );
  el.setAttribute(SCROLL_UNOWNED_ATTR, decl.why);
  return () => el.removeAttribute(SCROLL_UNOWNED_ATTR);
}

/**
 * `unownedScroller` for the life of a mounted element (null: nothing yet).
 * `decl` is read at attach: a declaration does not change while mounted.
 */
export function useUnownedScroller(
  el: HTMLElement | null,
  decl: UnownedScroller,
): void {
  const { why, task } = decl;
  useLayoutEffect(
    () => (el === null ? undefined : stampUnowned(el, { why, task })),
    [el, why, task],
  );
}
