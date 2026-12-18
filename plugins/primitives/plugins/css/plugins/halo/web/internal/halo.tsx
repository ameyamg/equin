import type { ReactNode } from "react";
import type { ClassName } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import "./halo.css";

/** How far the halo reaches past its child, in px — and so the room the
 *  wrapper reserves on every side. The spreads the repo's halos use (a
 *  line's 1px contrast edge … a map dot's 8px accuracy ring, a hint's 12px
 *  pulse beyond its 2px ring); add one here, with its rule in halo.css, when
 *  a halo needs it. */
export type HaloSpread = 1 | 2 | 3 | 4 | 6 | 8 | 12 | 14;

/** The halo's outline:
 *  - `round` — a dot, a knob, a disc, a pill button (`rounded-full`);
 *  - `square` — a bar, a short line (no radius);
 *  - `vertical-line` / `horizontal-line` — a line that runs the length of its
 *    container (a divider, a separator): the ring and its room are on the two
 *    long sides only, so the line still reaches both ends of its container
 *    instead of ending `spread` short of each. Square. */
export type HaloShape =
  "round" | "square" | "vertical-line" | "horizontal-line";

/** The radius of a child with corners of its own: a theme radius step (a
 *  `rounded-2xl` card, a `rounded-md` button — the theme's
 *  `--radius-<step>`), or `{ px }` for a radius that is data, not a token
 *  (the hints stage's empty box, rounded like the target it is placed over,
 *  measured at run time). */
export type HaloChildRadius =
  "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | { px: number };

/** What a halo is — everything but its child and its ring's colour. */
interface HaloBase {
  /** How far the ring reaches past the child (and the room reserved for it). */
  spread: HaloSpread;
  /** `round` (default), `square`, or a `vertical-line` / `horizontal-line`
   *  ringed on its long sides only. */
  shape?: HaloShape;
  /** The child's own corner radius, when it has one: the halo's corners are
   *  then that radius plus the spread, so the ring's inner edge meets the
   *  child's corners (and follows the theme's shape token). Overrides the
   *  shape's corners. */
  childRadius?: HaloChildRadius;
  /** The ring pulses: grows from the child's edge out to `spread` and fades,
   *  over and over (at rest at its full spread under reduced motion). */
  pulse?: boolean;
  /** Where the halo sits in its parent (a margin, an alignment, a position):
   *  the halo's box is what its parent lays out — the child is inside it. */
  className?: string;
}

/** Where the ring's colour comes from — at least one of:
 *  - `ringClassName` — a theme colour: `outline-<colour>` classes with their
 *    state variants (`group-hover/x:outline-…`) and a transition / animation
 *    of that colour or the ring's opacity — or a stylesheet's own class
 *    setting `outline-color`. Nothing else: the ring's geometry is this
 *    primitive's.
 *  - `ringColor` — a colour that is data, not a theme token (a track's colour
 *    the user picked): any CSS colour, set on the ring as it is. It wins over
 *    any colour in `ringClassName` (an inline style), so a state variant
 *    cannot change it — the caller passes the colour of the state it is in;
 *    `ringClassName` may still carry a transition of it. */
export type HaloRing =
  | { ringClassName: ClassName; ringColor?: string }
  | { ringColor: string; ringClassName?: ClassName };

/** What a halo is — everything but its child: the props of `<Halo>` and the
 *  options of `haloElement`, the same box either way. */
export type HaloOptions = HaloBase & HaloRing;

export type HaloProps = HaloOptions & {
  /** What the halo surrounds: one element with no inside of its own (a dot,
   *  a knob, a line, a round button), laid out in flow. */
  children: ReactNode;
};

/**
 * A glow around something with no inside — a status dot, a playhead knob, a
 * thin divider, a round play button — that owns the room it is painted in.
 *
 * The halo is a wrapper around its child whose padding IS the spread: the
 * glow is laid out like content, so a parent that cuts it (a scroller, an
 * `overflow: hidden` bar) or a neighbour that covers it does so visibly — the
 * same way it would cut the child — instead of silently truncating a ring
 * that overflowed into room the parent gave to someone else. The ring itself
 * is drawn inside the wrapper (an outline pulled back by the spread on a
 * click-through layer filling it), from the child's edge to the wrapper's.
 *
 * Only the spread is reserved. A blur glow (`0 0 16px …`) is light, not a
 * ring: keep it as the child's own `shadow-[…]` (a blurred shadow is not an
 * outside ring); where something cuts it, it fades out there.
 *
 * A ring around a box that holds content is `<Ringed>` (css/ring); a ring on a
 * box that IS what is marked is `state-ring` + `outline-<colour>`.
 */
export function Halo({
  spread,
  shape = "round",
  childRadius,
  ringClassName,
  ringColor,
  pulse = false,
  className,
  children,
}: HaloProps): ReactNode {
  return (
    <span
      className={cn("halo", className)}
      data-spread={spread}
      data-shape={shape}
      data-child-radius={childRadiusStep(childRadius)}
      style={childRadiusStyle(childRadius)}
    >
      {children}
      <span
        aria-hidden
        className={cn("halo-ring", ringClassName)}
        style={
          ringColor === undefined ? undefined : { outlineColor: ringColor }
        }
        data-pulse={pulse ? "" : undefined}
      />
    </span>
  );
}

/**
 * The same halo as `<Halo>`, built in the DOM — for a figure a script draws
 * imperatively (the story essay's friction chain), where there is no React
 * tree to render `<Halo>` into. Answers the halo's box with `child` in it and
 * the ring after it; the caller places the box where the child went. Swap the
 * child later with `halo.firstElementChild.replaceWith(…)`: the ring stays
 * the box's last child.
 */
export function haloElement(
  child: Element,
  {
    spread,
    shape = "round",
    childRadius,
    ringClassName,
    ringColor,
    pulse = false,
    className,
  }: HaloOptions,
): HTMLSpanElement {
  const halo = document.createElement("span");
  halo.className = cn("halo", className);
  halo.dataset.spread = String(spread);
  halo.dataset.shape = shape;
  const step = childRadiusStep(childRadius);
  if (step !== undefined) halo.dataset.childRadius = step;
  const radius = childRadiusStyle(childRadius);
  if (radius !== undefined) halo.style.borderRadius = radius.borderRadius;
  const ring = document.createElement("span");
  ring.setAttribute("aria-hidden", "true");
  ring.className = cn("halo-ring", ringClassName);
  if (ringColor !== undefined) ring.style.outlineColor = ringColor;
  if (pulse) ring.dataset.pulse = "";
  halo.append(child, ring);
  return halo;
}

/** A theme step is a `data-child-radius` rule in halo.css; a px radius has
 *  no rule — it is set on the halo as it is ({@link childRadiusStyle}). */
function childRadiusStep(
  childRadius: HaloChildRadius | undefined,
): Exclude<HaloChildRadius, { px: number }> | undefined {
  return typeof childRadius === "object" ? undefined : childRadius;
}

/** A px child radius: the halo's corners are it plus the spread, as a
 *  theme step's are in halo.css. */
function childRadiusStyle(
  childRadius: HaloChildRadius | undefined,
): { borderRadius: string } | undefined {
  return typeof childRadius === "object"
    ? { borderRadius: `calc(${childRadius.px}px + var(--halo-spread))` }
    : undefined;
}
