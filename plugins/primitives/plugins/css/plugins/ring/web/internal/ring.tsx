import type { ReactNode } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Layer } from "@plugins/primitives/plugins/css/plugins/layer/web";

/** The ring's stroke: `hairline` 0.5px (a frame's edge over a picture),
 *  `thin` 1px (a drop target, a cover's hairline), `medium` 1.5px, `regular`
 *  2px (the weight of `state-ring` and the focus ring). */
export type RingWeight = "hairline" | "thin" | "medium" | "regular";

/** An inset shadow on the layer, not an outline: a shadow anti-aliases a
 *  fractional width the way the rings it replaces did, where an outline snaps
 *  to whole device pixels (0.5px would draw as 1px at 1x, 1.5px as 1px). */
const WEIGHT: Record<RingWeight, string> = {
  hairline: "ring-inset ring-[0.5px]",
  thin: "ring-inset ring-1",
  medium: "ring-inset ring-[1.5px]",
  regular: "ring-inset ring-2",
};

export interface RingProps {
  /** The stroke width. */
  weight: RingWeight;
  /** The ring's colour, as `ring-<colour>` classes — with their state
   *  variants (`group-hover/x:ring-…`) and a `transition-shadow` when it
   *  changes. Nothing else: the ring's geometry is this primitive's. */
  className: string;
}

/**
 * The ring of a box AROUND other content — a drop target wrapping a row or a
 * section, a frame holding an image. Render it as the LAST child of a
 * `relative` box: a full-bleed layer inside the box's edge, over its
 * children, on the box's own corners (`rounded-inherit`), click-through and
 * hidden from assistive tech. A `span`, so an inline host (a token in a line
 * of text) holds it as validly as a block one.
 *
 * Inside the edge, so nothing around the box cuts it — a scroller, or the
 * opaque band of the next pinned section header, which hid the bottom of the
 * outside ring a collapsed Queue section showed under a drag. Over the
 * children, so a child filling the box (a selected row's fill, an opaque
 * image) does not hide it — which a ring on the box itself would be, since
 * the box paints its own ring under its positioned descendants.
 *
 * It sits at the `base` layer: last in DOM order, it paints over every earlier
 * positioned child of the box, and stays under what is raised above the box's
 * siblings (a pinned header, a sticky toolbar) — it never escapes the box's
 * own stacking.
 *
 * A ring on a box that IS the thing marked (a selected row, an invalid
 * field, a scroller under a drop) is `state-ring(-thin)` + `outline-<colour>`
 * on that box; focus needs nothing (the base ring).
 */
export function Ring({ weight, className }: RingProps): ReactNode {
  return (
    <Layer
      as="span"
      aria-hidden
      decorative
      className={cn("rounded-inherit", WEIGHT[weight], className)}
    />
  );
}
