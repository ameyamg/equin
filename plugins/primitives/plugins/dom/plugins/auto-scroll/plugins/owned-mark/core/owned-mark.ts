/**
 * On a scroller while auto-scroll's scroll owner owns it
 * (`research/2026-12-15-global-single-scroll-owner.md`): the owner is then
 * the one writer of its offset, and every compensator leaves it alone.
 * Inside auto-scroll the owner's own registry answers (`assertNotOwned`);
 * this mark is for a compensator below auto-scroll in the import graph
 * (`resize-anchor`, imported by ui-kit, which auto-scroll imports).
 */
export const SCROLL_OWNED_ATTR = "data-scroll-owned";

/** `el` is a scroller the scroll owner owns. */
export function isScrollOwned(el: Element): boolean {
  return el.hasAttribute(SCROLL_OWNED_ATTR);
}
