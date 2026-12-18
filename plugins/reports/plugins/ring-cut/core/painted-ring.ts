/**
 * The PAINTED side of the outside-ring classifier: what ring an element
 * draws past its border, read from its COMPUTED style — the browser's own
 * resolution of every spelling the syntax read cannot see (a `var()` /
 * `calc()` length, a ring held in a custom property, a `vw` spread, Tailwind's
 * `ring-(<var>)`, an arbitrary `[box-shadow:…]`, a variant-guarded inset
 * marker, a shadow built in script or set through `element.style`). Every
 * value here is the browser's canonical form: lengths in `px`, colours as
 * functions, `inset` written out.
 *
 * A ring is what ui-kit's outside-ring classifier (`ui-kit/core/outside-ring.ts`,
 * `ringLayerOf` / `outsideRingInBlock`) calls one: a `box-shadow` layer that is not inset, has no blur and
 * a positive spread, or an outline with a width — here measured instead of
 * judged by its sign: how far past each edge of the border box it reaches. An
 * invisible one (transparent colour, zero width, `none`) is no ring. A blurred
 * shadow is a glow, light, not a line; a `drop-shadow()` filter follows the
 * painted content's alpha, not the box, so its reach is not the box's and it
 * is not read.
 *
 * Pure: the page watch (`web/internal/ring-fault.ts`) reads the style and the
 * geometry. Kept here, beside its one reader, not in ui-kit's core barrel:
 * every module there re-keys the facet records that import it.
 */

/** The computed values a painted ring is read from (`getComputedStyle`). */
export interface PaintedRingStyle {
  boxShadow: string;
  outlineStyle: string;
  outlineWidth: string;
  outlineOffset: string;
  outlineColor: string;
}

/** How far a ring reaches past each edge of its element's border box, in CSS px. */
export interface RingReach {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** A ring an element paints past its border, as computed. */
export interface PaintedRing {
  /** What draws it: the computed declaration, e.g. `box-shadow: rgb(59, 130, 246) 0px 0px 0px 2px`. */
  text: string;
  /** `box-shadow` paints with the background (under every later sibling); `outline` paints over the content. */
  via: "box-shadow" | "outline";
  reach: RingReach;
}

/** `value` split on the `sep`s outside every parenthesis. */
function splitTopLevel(value: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === sep && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

/**
 * A computed colour's alpha, 0..1: `transparent` is 0, a `/ a` alpha
 * (`oklch(… / 0.5)`, `color(srgb … / 0)`, `/ 40%`) or `rgba(…, a)` is read,
 * any other colour is opaque.
 */
export function colorAlpha(color: string): number {
  const c = color.trim().toLowerCase();
  if (c === "transparent") return 0;
  const slash = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(c);
  if (slash) return Number(slash[1]) / (slash[2] === "%" ? 100 : 1);
  const rgba = /^rgba\((.*)\)$/.exec(c);
  if (rgba) {
    const args = rgba[1]!.split(",");
    return args.length === 4 ? Number(args[3]!.trim()) : 1;
  }
  return 1;
}

/** Does a computed colour paint nothing (alpha 0)? */
export function colorIsInvisible(color: string): boolean {
  return colorAlpha(color) === 0;
}

const PX = /^(-?\d*\.?\d+(?:e-?\d+)?)px$/;

/** A computed `<length>` in px; `undefined` for anything else (`auto`, a keyword). */
function px(word: string): number | undefined {
  const m = PX.exec(word.trim());
  return m ? Number(m[1]) : undefined;
}

/** The ring layers of a computed `box-shadow`, with their reach. */
function shadowRings(value: string): { layer: string; reach: RingReach }[] {
  if (value.trim() === "none") return [];
  const rings: { layer: string; reach: RingReach }[] = [];
  for (const raw of splitTopLevel(value, ",")) {
    const layer = raw.trim();
    // The colour is the one function (or keyword) of the layer; the rest is
    // lengths and `inset`.
    const colorMatch =
      /[a-z-]+\([^()]*(?:\([^()]*\)[^()]*)*\)|transparent|currentcolor/i.exec(
        layer,
      );
    const color = colorMatch?.[0] ?? "";
    const rest = colorMatch ? layer.replace(color, " ") : layer;
    const words = rest.trim().split(/\s+/);
    if (words.includes("inset")) continue;
    if (color !== "" && colorIsInvisible(color)) continue;
    const lengths = words.map(px).filter((n) => n !== undefined);
    if (lengths.length !== 4) continue;
    const [ox, oy, blur, spread] = lengths as [number, number, number, number];
    if (blur !== 0 || spread <= 0) continue;
    rings.push({
      layer,
      reach: {
        top: Math.max(0, spread - oy),
        right: Math.max(0, spread + ox),
        bottom: Math.max(0, spread + oy),
        left: Math.max(0, spread - ox),
      },
    });
  }
  return rings;
}

/** The outline's reach past the border (width + offset), or `undefined` when it paints nothing outside. */
function outlineReach(style: PaintedRingStyle): number | undefined {
  const s = style.outlineStyle.trim();
  if (s === "none" || s === "hidden" || s === "") return undefined;
  if (colorIsInvisible(style.outlineColor)) return undefined;
  const width = px(style.outlineWidth);
  if (width === undefined || width <= 0) return undefined;
  const reach = width + (px(style.outlineOffset) ?? 0);
  return reach > 0 ? reach : undefined;
}

/**
 * The ring an element paints past its border box, from its computed style, or
 * `undefined` when it paints none. Several ring layers (a `ring-2` with a
 * `ring-offset-2`) are one ring: the widest reach on each side, an outline's
 * and a shadow's together.
 */
export function paintedRingOf(
  style: PaintedRingStyle,
): PaintedRing | undefined {
  const outline = outlineReach(style);
  const layers = shadowRings(style.boxShadow);
  if (outline === undefined && layers.length === 0) return undefined;
  const none: RingReach = { top: 0, right: 0, bottom: 0, left: 0 };
  const all: RingReach =
    outline === undefined
      ? none
      : { top: outline, right: outline, bottom: outline, left: outline };
  const reach = layers.reduce<RingReach>(
    (r, l) => ({
      top: Math.max(r.top, l.reach.top),
      right: Math.max(r.right, l.reach.right),
      bottom: Math.max(r.bottom, l.reach.bottom),
      left: Math.max(r.left, l.reach.left),
    }),
    all,
  );
  const shadowText =
    layers.length === 0
      ? undefined
      : `box-shadow: ${layers.map((l) => l.layer).join(", ")}`;
  const outlineText =
    outline === undefined
      ? undefined
      : `outline: ${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}; outline-offset: ${style.outlineOffset}`;
  return {
    text: [outlineText, shadowText].filter((t) => t !== undefined).join("; "),
    // An outline paints over the in-flow content a shadow paints under: a
    // ring drawn by both is covered only where its outline is.
    via: outline === undefined ? "box-shadow" : "outline",
    reach,
  };
}

/** A rectangle in viewport px. */
export interface Rect {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type RingSide = keyof RingReach;

const SIDES: readonly RingSide[] = ["top", "right", "bottom", "left"];

/**
 * The sides on which `clip` cuts a ring while it leaves its element whole on
 * that side: the element's edge is inside the clip, the ring's edge past it.
 * A side where the element itself runs past the clip (scrolled partly out) is
 * the element being cut, ring and all — not a cut ring. Half a pixel of
 * tolerance absorbs subpixel layout. `clip` may be unbounded on an axis
 * (`±Infinity`: a scroller clipping only one axis).
 */
export function cutSides(box: Rect, reach: RingReach, clip: Rect): RingSide[] {
  const eps = 0.5;
  // An element entirely outside the clip shows nothing to cut.
  if (
    box.right <= clip.left ||
    box.left >= clip.right ||
    box.bottom <= clip.top ||
    box.top >= clip.bottom
  )
    return [];
  return SIDES.filter((side) => {
    if (reach[side] <= eps) return false;
    switch (side) {
      case "top":
        return (
          box.top >= clip.top - eps && box.top - reach.top < clip.top - eps
        );
      case "bottom":
        return (
          box.bottom <= clip.bottom + eps &&
          box.bottom + reach.bottom > clip.bottom + eps
        );
      case "left":
        return (
          box.left >= clip.left - eps && box.left - reach.left < clip.left - eps
        );
      case "right":
        return (
          box.right <= clip.right + eps &&
          box.right + reach.right > clip.right + eps
        );
    }
  });
}

/**
 * Points in the middle of a ring's band, two per side it reaches past (at a
 * third and two thirds of the side): where a cover over the ring is looked for.
 */
export function ringBandPoints(
  box: Rect,
  reach: RingReach,
): { side: RingSide; x: number; y: number }[] {
  const points: { side: RingSide; x: number; y: number }[] = [];
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  for (const f of [1 / 3, 2 / 3]) {
    if (reach.top > 0.5)
      points.push({
        side: "top",
        x: box.left + w * f,
        y: box.top - reach.top / 2,
      });
    if (reach.bottom > 0.5)
      points.push({
        side: "bottom",
        x: box.left + w * f,
        y: box.bottom + reach.bottom / 2,
      });
    if (reach.left > 0.5)
      points.push({
        side: "left",
        x: box.left - reach.left / 2,
        y: box.top + h * f,
      });
    if (reach.right > 0.5)
      points.push({
        side: "right",
        x: box.right + reach.right / 2,
        y: box.top + h * f,
      });
  }
  return points;
}
