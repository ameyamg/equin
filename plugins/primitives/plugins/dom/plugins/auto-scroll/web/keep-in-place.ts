import { assertNotOwned, ownerOfScroller } from "./scroll-owner";

/**
 * Run `change` — anything that re-lays-out `scroller`'s content (tiles resized,
 * rows re-wrapped) — and keep `anchor` where it was on screen: `scroller` is
 * scrolled by however far the change moved it. The zoom-around-a-point of a
 * scrolling layout: a grid resized under the pointer grows around the tile the
 * pointer is on instead of running away from it.
 *
 * Synchronous on purpose: the anchor is measured before `change`, and again
 * after (forcing one layout), and the scroll lands before the next paint, so
 * no frame shows the jump.
 *
 * On a scroller the scroll owner owns, the owner keeps it: the reader acts on
 * `anchor` (`actOn`), and nothing here writes. Compensates for: rollout — a
 * call site that may sit in an owned scroller or not (the decision card's
 * toggles: in a transcript, which is owned since the follower is the owner's
 * end mode, and in the Decisions inbox, which is not yet); gone with
 * keepInPlace at plan task 11 (task-1797374198-sf7e7t).
 */
export function keepInPlace(
  scroller: HTMLElement,
  anchor: Element | null,
  change: () => void,
): void {
  const owner = ownerOfScroller(scroller);
  if (owner !== undefined) {
    if (anchor !== null && scroller.contains(anchor) && anchor !== scroller)
      owner.actOn(anchor);
    change();
    return;
  }
  const before = anchor?.getBoundingClientRect().top;
  change();
  if (!anchor || before === undefined || !anchor.isConnected) return;
  const moved = anchor.getBoundingClientRect().top - before;
  if (moved !== 0) scroller.scrollTop += moved;
}

/**
 * The second half of {@link keepInPlace}, for a change already committed: a
 * React re-layout moved the anchor by `moved` px (its new top less the one
 * read before the change — a caller that knows where the anchor lands from
 * its own numbers, as a windowed layout does for a tile it may not have
 * drawn), so scroll `scroller` by the same amount and it is back where it
 * was. The document's scroller scrolls the window. Call it before paint (a
 * layout effect), so no frame shows the jump.
 */
export function keepInPlaceAfter(scroller: HTMLElement, moved: number): void {
  assertNotOwned(scroller, "keepInPlaceAfter");
  if (moved === 0) return;
  if (
    scroller === document.scrollingElement ||
    scroller === document.documentElement
  ) {
    window.scrollBy(0, moved);
    return;
  }
  scroller.scrollTop += moved;
}
