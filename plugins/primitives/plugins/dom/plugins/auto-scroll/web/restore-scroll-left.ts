/**
 * Put a sideways scroller back at a `left` offset read before a commit that
 * may have clamped it: a commit that removes content before inserting what
 * keeps the scroll area open (a stand-in, the replacement) lets anything that
 * forces a layout in between see short content, and the browser clamps — so
 * the reader jumps though the area is back before paint (miller's row of
 * columns, a tab strip keeping its active tab in sight). A compensation, not a
 * navigation: it announces nothing.
 *
 * Horizontal only, by design: the scroll owner owns a vertical offset, and a
 * vertical restore beside it would be a second writer (the vertical half of
 * the old `restoreScrollOffset` went at stage 3, task-1797538775-gp8lt5 — an
 * owned scroller's offset across a reload is the owner's `restore`).
 */
export function restoreScrollLeft(scroller: HTMLElement, left: number): void {
  if (scroller.scrollLeft !== left) scroller.scrollLeft = left;
}
