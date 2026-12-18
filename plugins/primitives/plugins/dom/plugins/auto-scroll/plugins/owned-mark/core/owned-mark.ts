/**
 * On a scroller while auto-scroll's scroll owner owns it
 * (`research/2026-12-15-global-single-scroll-owner.md`): the owner is then
 * the one writer of its offset, and every compensator leaves it alone.
 * Inside auto-scroll the owner's own registry answers (`assertNotOwned`);
 * this mark is for a compensator in a child plugin of auto-scroll
 * (`resize-anchor`), which cannot import its parent.
 */
export const SCROLL_OWNED_ATTR = "data-scroll-owned";

/**
 * On the room marker a scroller's end is held by — the scroll owner's, or
 * `holdScrollRoom`'s on a scroller not owned yet: a 1px first child whose
 * `top` the holder writes. It is no content: nothing else may move it or put
 * anything in it. Overscroll-hint's bounce moved it as a content layer and
 * hung its end anchor inside it; the owner then moved the marker, carrying
 * the anchor a scroller's height past the end, and the reader's next wheel
 * scrolled into that room and was clamped back (Mail's Inbox, 354 px at its
 * end, task-1797374219-g6rkgs).
 */
export const SCROLL_ROOM_ATTR = "data-scroll-room";

/** `el` is a scroll room marker (`SCROLL_ROOM_ATTR`). */
export function isScrollRoom(el: Element): boolean {
  return el.hasAttribute(SCROLL_ROOM_ATTR);
}

/**
 * On a scroller while overscroll-hint's bounce draws its content displaced
 * (a wheel or a pull at an edge that scrolled nothing): its boxes are drawn
 * moved, its layout is not. Nothing that keeps a reader's place may read
 * the displacement as content moving: the scroll owner read the bounce at
 * the end as its anchor moving up and raised its end room to follow it,
 * leaving the scroller 3 px past its end (task-1797374219-g6rkgs). No flaw
 * in either API: the bounce draws with `top` / `transform`, which a rect
 * read cannot tell from layout, so the bounce says so.
 */
export const SCROLL_BOUNCE_ATTR = "data-overscroll-bounce";

/** `el` is a scroller whose content a bounce draws displaced. */
export function isBouncing(el: Element): boolean {
  return el.hasAttribute(SCROLL_BOUNCE_ATTR);
}

/** `el` is a scroller the scroll owner owns. */
export function isScrollOwned(el: Element): boolean {
  return el.hasAttribute(SCROLL_OWNED_ATTR);
}

/**
 * Why a vertical scroller is NOT owned by the scroll owner — the closed set
 * of written reasons a declaration may give (`unownedScroller`,
 * `<Scroll unowned>`). Owning is the rule (one writer per scroller,
 * `research/2026-12-15-global-single-scroll-owner.md`); each reason names a
 * scroller the owner cannot serve, never a scroller nobody got round to.
 */
export const UNOWNED_REASONS = {
  "third-party-writer":
    "a library writes its offset itself, from no input the owner hears (base-ui's Select list: the selected option laid over the trigger, the hover arrows); owned, every such write is put back",
  "never-scrolls":
    "a box that clips one full-height node and never scrolls (a map backdrop): owning it would only reconcile on every mutation inside",
  "draws-its-own-scroll":
    "the content scrolls by drawing (a canvas, a map, a terminal grid), not by moving boxes the owner could anchor on",
  "library-owns-children":
    "a library manages the scroller's children (Lexical's editable root removes any node it did not make), so the owner's room marker, its first child, cannot live there",
  figure:
    "a drawn picture of another product's UI (the website story's data views, in a shadow root): no app content scrolls there, and its scroll writes are the picture's own animation",
  "test-control":
    "an e2e control: shows what the reader sees WITHOUT the owner, so a case can be told red without it",
} as const;

/** One of the closed reasons a scroller may be declared unowned for. */
export type UnownedReason = keyof typeof UNOWNED_REASONS;

/**
 * A declaration that a vertical scroller is not owned: `why` from the closed
 * set, and `task` when it is debt (the task that takes it away).
 */
export interface UnownedScroller {
  readonly why: UnownedReason;
  readonly task?: string;
}

/**
 * On a vertical scroller declared unowned (`unownedScroller`, `<Scroll
 * unowned>`): its value is the reason. The scroll owner refuses to own a
 * scroller carrying it.
 */
export const SCROLL_UNOWNED_ATTR = "data-scroll-unowned";

/** `el` is a scroller declared unowned, with the reason; else null. */
export function declaredUnowned(el: Element): UnownedReason | null {
  const why = el.getAttribute(SCROLL_UNOWNED_ATTR);
  return why !== null && why in UNOWNED_REASONS ? (why as UnownedReason) : null;
}
