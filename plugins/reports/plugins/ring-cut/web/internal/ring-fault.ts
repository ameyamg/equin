import {
  cutSides,
  paintedRingOf,
  ringBandPoints,
  type PaintedRing,
  type Rect,
  type RingReach,
  type RingSide,
  colorAlpha,
} from "@plugins/reports/plugins/ring-cut/core";

/**
 * A ring the page paints that the reader does not see whole: cut by a
 * clipping ancestor (or the window) on a side where its element is whole, or
 * painted over by something opaque in the same scroller.
 */
export type RingFault = {
  cause: "clipped" | "covered";
  element: Element;
  ring: PaintedRing;
  sides: RingSide[];
  /** What cuts or covers it; null = the window's own edge. */
  by: Element | null;
};

/**
 * The two named roles painted outside their box on purpose (ui-kit's
 * app.css): a cut-out is cut together with the badge it rings, a spotlight's
 * scrim is cropped by design. Read by the class that names the role — the
 * role itself, never a feature's claim about its layout.
 */
const OUTSIDE_BY_DESIGN = /(^|:)(cutout-(thin|medium|regular)|spotlight)$/;

function isOutsideByDesign(el: Element): boolean {
  for (const token of el.classList)
    if (OUTSIDE_BY_DESIGN.test(token)) return true;
  return false;
}

/** The ring `el` paints past its border, as computed, or undefined. The cheap first read every audited element gets. */
export function ringOf(el: Element): PaintedRing | undefined {
  const s = getComputedStyle(el);
  return paintedRingOf({
    boxShadow: s.boxShadow,
    outlineStyle: s.outlineStyle,
    outlineWidth: s.outlineWidth,
    outlineOffset: s.outlineOffset,
    outlineColor: s.outlineColor,
  });
}

/**
 * Is the ring `el` paints (if any) whole on screen? The fault, or null when
 * it paints none or the reader sees all of it. Reads the computed style and
 * the layout: call it after a paint, when both are clean.
 */
export function findRingFault(el: Element): RingFault | null {
  const ring = ringOf(el);
  if (ring === undefined || isOutsideByDesign(el)) return null;
  if (!shown(el)) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const reach = scaled(ring.reach, scaleOf(el, rect));
  const box: Rect = rect;
  const clips = clippers(el);
  for (const c of clips) {
    const sides = cutSides(box, reach, c.clip);
    if (sides.length > 0)
      return { cause: "clipped", element: el, ring, sides, by: c.by };
  }
  // A cover is looked for inside the ring's own scroller (or clip): content
  // that moves with it, such as a sticky header over a card. A popover, a
  // window or a toast over it is another surface, there to cover.
  const scope = scrollerOf(clips);
  if (scope === null) return null;
  const cover = coverOf(el, box, reach, ring, scope);
  return cover === null
    ? null
    : {
        cause: "covered",
        element: el,
        ring,
        sides: cover.sides,
        by: cover.by,
      };
}

/**
 * Where a cover is looked for: the ring's nearest scroller, else its
 * outermost clip, else nowhere (a ring on the page's own ground has no
 * content moving over it but other surfaces).
 */
function scrollerOf(clips: { by: Element | null }[]): Element | null {
  const elements = clips
    .map((c) => c.by)
    .filter((e): e is Element => e !== null);
  const scroller = elements.find((e) => {
    const cs = getComputedStyle(e);
    return /(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`);
  });
  return scroller ?? elements.at(-1) ?? null;
}

/** Shown at all: not hidden, not invisible, not fully transparent (a hover-reveal at rest). */
function shown(el: Element): boolean {
  // Safari 17.4+ (newer than the browser floor): without it, every element
  // with a box counts as shown — a fault there is still a painted ring.
  if (typeof el.checkVisibility !== "function") return true;
  return el.checkVisibility({
    opacityProperty: true,
    visibilityProperty: true,
  });
}

/** The element's on-screen scale (a `scale()` / zoom transform), which scales its ring with it. */
function scaleOf(el: Element, rect: DOMRect): number {
  if (!(el instanceof HTMLElement) || el.offsetWidth === 0) return 1;
  return rect.width / el.offsetWidth;
}

function scaled(r: RingReach, k: number): RingReach {
  return {
    top: r.top * k,
    right: r.right * k,
    bottom: r.bottom * k,
    left: r.left * k,
  };
}

const CONTAIN_CLIPS = /\b(paint|strict|content)\b/;

/**
 * Does `cs` make its element the containing block of a descendant positioned
 * `position` (an absolute one: any positioned box; a fixed one: only a
 * transform, filter, perspective, containment or will-change)?
 */
function containsPositioned(
  cs: CSSStyleDeclaration,
  position: string,
): boolean {
  const forFixed =
    cs.transform !== "none" ||
    cs.translate !== "none" ||
    cs.rotate !== "none" ||
    cs.scale !== "none" ||
    cs.perspective !== "none" ||
    cs.filter !== "none" ||
    cs.backdropFilter !== "none" ||
    /\b(layout|paint|strict|content)\b/.test(cs.contain) ||
    /\b(transform|perspective|filter)\b/.test(cs.willChange) ||
    (cs.containerType !== "" && cs.containerType !== "normal");
  if (position === "fixed") return forFixed;
  return forFixed || cs.position !== "static";
}

/** A clipping ancestor's clip, in viewport px: its padding box on the axes it clips. */
function clipOf(node: HTMLElement, cs: CSSStyleDeclaration): Rect | null {
  const contain = CONTAIN_CLIPS.test(cs.contain);
  const x = contain || cs.overflowX !== "visible";
  const y = contain || cs.overflowY !== "visible";
  if (!x && !y) return null;
  // Overflow does not apply to an inline box.
  if (cs.display === "inline" || cs.display === "contents") return null;
  const r = node.getBoundingClientRect();
  const left = r.left + node.clientLeft;
  const top = r.top + node.clientTop;
  // `overflow: clip` may draw its edge a margin past the padding box, on
  // the axes it clips (its last length; a visual box keyword is not read).
  const clipMargin = /(-?[\d.]+)px\s*$/.exec(cs.overflowClipMargin);
  const margin = clipMargin ? Number(clipMargin[1]) : 0;
  const mx = cs.overflowX === "clip" ? margin : 0;
  const my = cs.overflowY === "clip" ? margin : 0;
  return {
    left: x ? left - mx : -Infinity,
    right: x ? left + node.clientWidth + mx : Infinity,
    top: y ? top - my : -Infinity,
    bottom: y ? top + node.clientHeight + my : Infinity,
  };
}

/**
 * Every clip `el` is painted under, innermost first, the window last: the
 * ancestors whose overflow (or paint containment) holds it — an absolute or
 * fixed box escapes every ancestor between it and its containing block.
 */
function clippers(el: Element): { by: Element | null; clip: Rect }[] {
  const out: { by: Element | null; clip: Rect }[] = [];
  let position = getComputedStyle(el).position;
  for (
    let node = el.parentElement;
    node !== null &&
    node !== document.body &&
    node !== document.documentElement;
    node = node.parentElement
  ) {
    const cs = getComputedStyle(node);
    if (
      (position === "absolute" || position === "fixed") &&
      !containsPositioned(cs, position)
    )
      continue;
    position = cs.position;
    const clip = clipOf(node, cs);
    if (clip !== null) out.push({ by: node, clip });
  }
  const root = document.documentElement;
  out.push({
    by: null,
    clip: {
      top: 0,
      left: 0,
      right: root.clientWidth,
      bottom: root.clientHeight,
    },
  });
  return out;
}

// --- Covers -----------------------------------------------------------------

const REPLACED = new Set([
  "IMG",
  "VIDEO",
  "CANVAS",
  "IFRAME",
  "OBJECT",
  "EMBED",
]);

/**
 * Does `h` paint something opaque where it is hit (an opaque background, a
 * background image, replaced content)? A translucent wash (a hover tint, a
 * row stripe) lets the ring show through and is no cover.
 */
function opaque(h: Element): boolean {
  if (REPLACED.has(h.tagName)) return true;
  const cs = getComputedStyle(h);
  if (cs.backgroundImage !== "none") return true;
  return colorAlpha(cs.backgroundColor) >= OPAQUE_ALPHA;
}

/** The alpha from which a background hides what is under it. */
const OPAQUE_ALPHA = 0.9;

/**
 * Where a box's subtree paints among its common ancestor's other children:
 * the outermost box on its path that is positioned or stacks on its own
 * decides (CSS 2.1 appendix E, simplified): a negative z-index under the
 * flow, the in-flow boxes, then positioned and stacking boxes by z-index.
 */
function layerOf(node: Element, upTo: Element): { bucket: number; z: number } {
  let layer = { bucket: 1, z: 0 };
  for (
    let n: Element | null = node;
    n !== null && n !== upTo;
    n = n.parentElement
  ) {
    const cs = getComputedStyle(n);
    const z = cs.zIndex === "auto" ? 0 : Number(cs.zIndex);
    const positioned = cs.position !== "static";
    const stacks =
      positioned ||
      Number(cs.opacity) < 1 ||
      cs.transform !== "none" ||
      cs.filter !== "none" ||
      cs.isolation === "isolate" ||
      cs.mixBlendMode !== "normal" ||
      cs.clipPath !== "none" ||
      /\b(paint|strict|content)\b/.test(cs.contain) ||
      /\b(transform|opacity|filter|z-index)\b/.test(cs.willChange) ||
      (cs.zIndex !== "auto" &&
        /(flex|grid)/.test(
          n.parentElement ? getComputedStyle(n.parentElement).display : "",
        ));
    if (stacks) layer = z < 0 ? { bucket: 0, z } : { bucket: 2, z };
  }
  return layer;
}

/** The deepest element holding both. */
function commonAncestor(a: Element, b: Element): Element | null {
  for (let n: Element | null = a; n !== null; n = n.parentElement)
    if (n.contains(b)) return n;
  return null;
}

/**
 * Does `h` paint over the ring `el` paints? Compared under their common
 * ancestor: a higher layer wins; in one layer the later box wins, except that
 * an outline in the flow paints after every in-flow box's background and
 * content, and replaced content paints over any in-flow shadow.
 */
function paintsOver(h: Element, el: Element, ring: PaintedRing): boolean {
  const common = commonAncestor(h, el);
  if (common === null) return false;
  const lh = layerOf(h, common);
  const le = layerOf(el, common);
  if (lh.bucket !== le.bucket) return lh.bucket > le.bucket;
  if (lh.z !== le.z) return lh.z > le.z;
  const later =
    (el.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  if (le.bucket !== 1) return later;
  if (ring.via === "outline") return false;
  return later || REPLACED.has(h.tagName);
}

/**
 * An opaque box in `scope` painting over the ring's band, and the sides where
 * it does, or null. Read by hit-testing the middle of the band (so a
 * `pointer-events: none` cover is not seen) and walking the hits down to the
 * first ancestor of the ring's element: what lies under that paints under the
 * ring too.
 */
function coverOf(
  el: Element,
  box: Rect,
  reach: RingReach,
  ring: PaintedRing,
  scope: Element,
): { by: Element; sides: RingSide[] } | null {
  const root = document.documentElement;
  let by: Element | null = null;
  const sides = new Set<RingSide>();
  for (const p of ringBandPoints(box, reach)) {
    if (
      p.x < 0 ||
      p.y < 0 ||
      p.x >= root.clientWidth ||
      p.y >= root.clientHeight
    )
      continue;
    const h = coverAt(el, p.x, p.y, ring, scope);
    // The element's own edge under the same cover is the element covered
    // (scrolled under a sticky header), ring and all — not a covered ring.
    if (h === null || coversElementEdge(h, el, p)) continue;
    by ??= h;
    sides.add(p.side);
  }
  return by === null ? null : { by, sides: [...sides] };
}

/** The opaque box in `scope` painting over the ring at (x, y), or null. */
function coverAt(
  el: Element,
  x: number,
  y: number,
  ring: PaintedRing,
  scope: Element,
): Element | null {
  for (const h of document.elementsFromPoint(x, y)) {
    if (h === el || el.contains(h)) continue;
    if (h.contains(el)) return null;
    if (!scope.contains(h)) continue;
    if (opaque(h) && paintsOver(h, el, ring)) return h;
  }
  return null;
}

/**
 * Is `h` also over the element's own edge next to point `p` (a pixel inside
 * the border box)? Unknown (the element is not hit there: pointer-events
 * none, or another box) counts as covered, so the doubt never files.
 */
function coversElementEdge(
  h: Element,
  el: Element,
  p: { side: RingSide; x: number; y: number },
): boolean {
  const r = el.getBoundingClientRect();
  const inside = {
    top: { x: p.x, y: r.top + 1 },
    bottom: { x: p.x, y: r.bottom - 1 },
    left: { x: r.left + 1, y: p.y },
    right: { x: r.right - 1, y: p.y },
  }[p.side];
  const hits = document.elementsFromPoint(inside.x, inside.y);
  const hi = hits.indexOf(h);
  const ei = hits.findIndex((e) => e === el || el.contains(e));
  return ei === -1 || (hi !== -1 && hi < ei);
}
