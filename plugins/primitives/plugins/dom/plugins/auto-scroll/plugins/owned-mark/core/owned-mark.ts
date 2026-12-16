/**
 * On a scroller while auto-scroll's scroll owner owns it
 * (`research/2026-12-15-global-single-scroll-owner.md`): the owner is then
 * the one writer of its offset, and every compensator leaves it alone.
 * Inside auto-scroll the owner's own registry answers (`assertNotOwned`);
 * this mark is for a compensator below auto-scroll in the import graph
 * (`resize-anchor`, imported by ui-kit, which auto-scroll imports).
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
