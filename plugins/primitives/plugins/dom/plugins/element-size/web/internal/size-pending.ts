/**
 * A box that sizes itself late says so while its size is not known yet: a
 * fitted `InlineFrame` (embed/frame) is 0 px until its document reports its
 * height. Not known yet is a state, not a value — read as 0, a swap moving
 * from the content before it (collapsible's `FoldSwap`) would shrink to
 * nothing first and grow back once the size arrives. Whoever moves layout
 * towards such a box holds while it is pending.
 */
export const SIZE_PENDING_ATTR = "data-size-pending";

/**
 * The boxes at or inside `el` whose size is not known yet — laid out or not:
 * a reader that holds for them decides which count (one under a closed fold,
 * `display: none`, will not report until shown).
 */
export function pendingSizesIn(el: Element): Element[] {
  return [
    ...(el.hasAttribute(SIZE_PENDING_ATTR) ? [el] : []),
    ...el.querySelectorAll(`[${SIZE_PENDING_ATTR}]`),
  ];
}
