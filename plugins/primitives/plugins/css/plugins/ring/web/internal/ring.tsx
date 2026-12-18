import type { ReactNode } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Layer } from "@plugins/primitives/plugins/css/plugins/layer/web";
import { afterLayout } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import type { RingWeight } from "@plugins/primitives/plugins/css/plugins/ring/core";
import { ringClassFault, ringHostFault } from "./ring-rules";

/** `RING_WIDTH` (core) as Tailwind classes — literal, so Tailwind sees them.
 *  An inset shadow on the layer, not an outline: a shadow anti-aliases a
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
   *  changes. Nothing else: the ring's geometry is this primitive's, and any
   *  other class throws at render. */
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
 * Its two rules throw when broken (`ring-rules.ts`): a `className` token that
 * is not a ring colour (at render), and a parent that is not positioned
 * (when the ring is attached). Its corners are the parent's by construction.
 *
 * A ring on a box that IS the thing marked (a selected row, an invalid
 * field, a scroller under a drop) is `state-ring(-thin)` + `outline-<colour>`
 * on that box; focus needs nothing (the base ring).
 */
export function Ring({ weight, className }: RingProps): ReactNode {
  const fault = ringClassFault(className);
  if (fault !== undefined)
    throw new Error(
      `<Ring className> takes ring colours only (ring-<colour>, its variants, a transition); got \`${fault}\`. The width is \`weight\`; the geometry is the primitive's.`,
    );
  return (
    <Layer
      as="span"
      ref={assertPositionedHost}
      aria-hidden
      decorative
      className={cn("rounded-inherit", WEIGHT[weight], className)}
    />
  );
}

/**
 * The ring's parent must be positioned: read once, after the layout of the
 * frame the ring is attached in (`afterLayout`) — never in the ref callback,
 * where `getComputedStyle` forced a style recalc of the whole dirty document
 * on React's commit path, once per ring mounted: every windowed row drawing a
 * cover frame paid it (Jukebox's All songs: ~1.6 ms per wheel notch,
 * `virtual-rows/e2e/wheel-cost.ts --profile 1`). After layout the styles are
 * computed and the read is free; a fault still throws, from the phase.
 */
function assertPositionedHost(el: HTMLElement | null): (() => void) | void {
  if (el === null) return;
  return afterLayout(
    () => {
      const parent = el.parentElement;
      if (!parent) return;
      const fault = ringHostFault(
        getComputedStyle(el).position,
        getComputedStyle(parent),
      );
      if (fault !== undefined)
        throw new Error(
          `<Ring> must be the child of a positioned box: ${fault} (host: <${parent.tagName.toLowerCase()} class="${parent.className}">).`,
        );
    },
    () => el,
  );
}
