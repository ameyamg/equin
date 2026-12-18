import type { ComponentPropsWithRef, ElementType, ReactNode } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Layer } from "@plugins/primitives/plugins/css/plugins/layer/web";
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

/** The attribute `<Ringed>` stamps on the box it renders, which each of its
 *  rings finds on its parent. */
const HOST_ATTR = "data-ringed";

/** One ring a `<Ringed>` box draws over its children. */
export interface OverRing {
  /** The stroke width. */
  weight: RingWeight;
  /** The ring's colour, as `ring-<colour>` classes — with their state
   *  variants (`group-hover/x:ring-…`) and a `transition-shadow` when it
   *  changes. Nothing else: the ring's geometry is this primitive's, and any
   *  other class throws at render. */
  colour: string;
}

export type RingedProps<C extends ElementType = "div"> = {
  /** The box's element or component — a `span` in a line of text, a
   *  `button`, a layout primitive (`Clip`, `Inline`). It must render its
   *  `children` as its own element's children and pass that element the rest
   *  of its props (`className`, `data-*`); a ring whose parent is not the box
   *  throws when attached. Defaults to a `div`. */
  as?: C;
  /** The ring(s) drawn over the box's children, in paint order; `null` while
   *  none shows (a drop target not under a drag). The box is positioned
   *  either way, so toggling a ring never changes what its children are
   *  laid out against. */
  ring: OverRing | readonly OverRing[] | null;
  /** The box's own classes — its size, its corners (the rings take them),
   *  its fill. Its position is `relative` unless this gives another one
   *  (`absolute`, `sticky`, …); `static` throws. */
  className?: string;
  children?: ReactNode;
  /** Positioned chrome painted OVER the rings, after them in the box — a
   *  corner × on a token, a card's overlay chips, a table's grips — which a
   *  ring's edge must not draw across. */
  above?: ReactNode;
} & Omit<
  ComponentPropsWithRef<C>,
  "as" | "ring" | "className" | "children" | "above"
>;

/**
 * A box AROUND other content that draws a ring over it — a drop target
 * wrapping a row or a section, a frame holding an image, a selected token
 * around its thumbnail. The box is the primitive's: positioned (`relative`),
 * and its rings come after its children (only `above` follows them) — full-bleed layers inside its edge,
 * over its children, on its own corners (`rounded-inherit`), click-through
 * and hidden from assistive tech (`span`s, so an inline box holds them as
 * validly as a block one). There is no ring without the box it rings, so
 * a ring cannot be put in a box that does not hold it. (The box's position
 * is checked in its class string only: a `style` or a stylesheet that makes
 * it `static` is not caught.)
 *
 * Inside the edge, so nothing around the box cuts the ring — a scroller, or
 * the opaque band of the next pinned section header, which hid the bottom of
 * the outside ring a collapsed Queue section showed under a drag. Over the
 * children, so a child filling the box (a selected row's fill, an opaque
 * image) does not hide it — which a ring on the box itself would be, since
 * the box paints its own ring under its positioned descendants.
 *
 * Each ring sits at the `base` layer: after the children in DOM order, it paints over every
 * earlier positioned child of the box, and stays under what is raised above
 * the box's siblings (a pinned header, a sticky toolbar, a `raised` chrome).
 *
 * A ring on a box that IS the thing marked (a selected row, an invalid
 * field, a scroller under a drop) is `state-ring(-thin)` + `outline-<colour>`
 * on that box; focus needs nothing (the base ring).
 */
export function Ringed<C extends ElementType = "div">({
  as,
  ring,
  className,
  children,
  above,
  ...rest
}: RingedProps<C>): ReactNode {
  const As: ElementType = as ?? "div";
  const rings = ring === null ? [] : isRingList(ring) ? ring : [ring];
  for (const r of rings) {
    const fault = ringClassFault(r.colour);
    if (fault !== undefined)
      throw new Error(
        `<Ringed ring={{ colour }}> takes ring colours only (ring-<colour>, its variants, a transition); got \`${fault}\`. The width is \`weight\`; the geometry is the primitive's.`,
      );
  }
  const boxClass = cn("relative", className);
  const hostFault = ringHostFault(boxClass);
  if (hostFault !== undefined)
    throw new Error(`<Ringed className="${className}">: ${hostFault}.`);
  return (
    <As {...rest} {...{ [HOST_ATTR]: "" }} className={boxClass}>
      {children}
      {rings.map((r, i) => (
        <Layer
          // The rings are a fixed list per call site; their order is their key.
          key={i}
          as="span"
          ref={assertRingedParent}
          aria-hidden
          decorative
          className={cn("rounded-inherit", WEIGHT[r.weight], r.colour)}
        />
      ))}
      {above}
    </As>
  );
}

function isRingList(
  ring: OverRing | readonly OverRing[],
): ring is readonly OverRing[] {
  return Array.isArray(ring);
}

/**
 * The ring's parent is the box `<Ringed>` rendered. Structural, so it is read
 * in the ref callback for free (no style read) and holds in jsdom too.
 *
 * Compensates for: `as` takes any component, and `<Ringed>` cannot see
 * whether that component renders its children straight into the element it
 * gives the box's props (a component wrapping them in an inner box would put
 * the rings there) — tsc has no type for "renders its children in place"
 * (task-1797557688-1yueza).
 */
function assertRingedParent(el: HTMLElement | null): void {
  if (el === null) return;
  const parent = el.parentElement;
  if (parent?.hasAttribute(HOST_ATTR)) return;
  throw new Error(
    `<Ringed as={…}> must render its children as the children of the element it passes its props to: a ring's parent is <${parent?.tagName.toLowerCase() ?? "none"} class="${parent?.className ?? ""}">, not the ringed box.`,
  );
}
