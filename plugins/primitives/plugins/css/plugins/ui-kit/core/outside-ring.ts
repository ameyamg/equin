/**
 * What an OUTSIDE ring is, in every spelling the repo writes one: a ring
 * painted past its element's border, where a clipping ancestor (a scroller, a
 * sheet, a `region-line` bar) or an opaque sibling cuts it.
 *
 *   - a `box-shadow` layer that is not `inset`, has no blur and a positive
 *     spread (`0 0 0 2px <colour>`) — {@link ringLayerOf};
 *   - an outline with a width and an offset that is not negative
 *     (`outline: 2px solid; outline-offset: 2px`) — {@link outsideRingInBlock};
 *   - Tailwind's `ring-N` / `ring-offset-N` / `outline-N` widths and an
 *     arbitrary ring shadow (`shadow-[0_0_0_2px_…]`) — {@link outsideRingClass}.
 *
 * One classifier, read by every guard: the `ui-kit/no-outside-ring` lint
 * (class names anywhere in script, inline styles, CSS held in strings), the
 * `ui-kit:no-outside-ring-css` check (plugin stylesheets) and the shadow token
 * group (a cover shadow's value). It imports nothing, so a lint rule loads it
 * by relative path.
 *
 * Values written through `var()` / `calc()` are not resolved, so they pass: a
 * syntax read cannot know what a variable holds.
 */

/**
 * The first RING layer of a `box-shadow` value: a layer that is not `inset`,
 * has no blur and a positive spread (`0 0 0 1px <colour>`) — a hard line
 * painted OUTSIDE the box. `undefined` when the value holds none.
 *
 * Only layers written with plain lengths are read: a `var()` / `calc()`
 * length (or a whole-value `var(--shadow-sm)`) is not resolved, so it passes.
 */
export function ringLayerOf(value: string): string | undefined {
  for (const layer of splitTopLevel(value, ",")) {
    const outside = layer.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, "()");
    const words = outside.trim().split(/\s+/);
    // An inset layer is drawn inside; a transparent one draws nothing.
    if (words.includes("inset") || words.includes("transparent")) continue;
    const lengths = words
      .map((w) => /^(-?\d*\.?\d+)(px|rem|em)?$/.exec(w))
      .filter((m) => m !== null)
      .map((m) => Number(m[1]));
    // offset-x offset-y blur spread
    if (lengths.length === 4 && lengths[2] === 0 && lengths[3]! > 0)
      return layer.trim();
  }
  return undefined;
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

/** One declaration of a block: its property (lowercase), value and where it starts. */
export interface RingDeclaration {
  prop: string;
  value: string;
  /** Where the declaration starts in the source it was read from. */
  index: number;
}

/** An outside ring found in a source: where it starts and what it says. */
export interface OutsideRing {
  index: number;
  text: string;
  /**
   * Where each declaration drawing it starts (`index` among them): an outline
   * and the `outline-offset` that puts it outside. A marker directly before
   * any of them vouches for the ring.
   */
  at: readonly number[];
}

const OUTLINE_STYLES = new Set([
  "auto",
  "solid",
  "dashed",
  "dotted",
  "double",
  "groove",
  "ridge",
  "inset",
  "outset",
]);

/** A plain non-negative length, or a width keyword: what an outline width says. */
function widthOf(word: string): number | undefined {
  if (word === "thin" || word === "medium" || word === "thick") return 1;
  const m = /^(\d*\.?\d+)(px|rem|em)?$/.exec(word);
  return m ? Number(m[1]) : undefined;
}

/**
 * Does an `outline` shorthand draw a line? It needs a style (a bare width
 * draws nothing: the style defaults to `none`) and no zero width. A
 * `var()` is not resolved: a value whose style is not written passes.
 */
function outlineDraws(value: string): boolean {
  const words = value
    .replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, "()")
    .trim()
    .toLowerCase()
    .split(/\s+/);
  if (!words.some((w) => OUTLINE_STYLES.has(w))) return false;
  if (words.includes("transparent")) return false;
  return !words.some((w) => widthOf(w) === 0);
}

/**
 * The offset an outline is drawn at: `inside` (negative), `outside` (zero or
 * positive) or `unknown` (a `var()`, a `calc()` not starting negative).
 */
function offsetSide(
  value: string | undefined,
): "inside" | "outside" | "unknown" {
  if (value === undefined) return "outside";
  const v = value.trim().toLowerCase();
  if (v.startsWith("-") || v.startsWith("calc(-")) return "inside";
  if (/^(\d*\.?\d+)(px|rem|em)?$/.test(v)) return "outside";
  return "unknown";
}

/**
 * The outside ring one declaration block draws, if any: a ring `box-shadow`
 * layer, or an outline with a width at an offset that is not negative (the
 * offset read from the SAME block — `outline: 2px solid; outline-offset:
 * -2px` is drawn inside), or a positive `outline-offset` alone (it moves an
 * outline set elsewhere past the border).
 *
 * Custom properties (`--peek-ring: 0 0 0 2px …`) are not read: a token's
 * value is judged where its owner declares it.
 */
export function outsideRingInBlock(
  decls: readonly RingDeclaration[],
): OutsideRing | undefined {
  return outsideRingsInBlock(decls)[0];
}

/** Every outside ring one declaration block draws ({@link outsideRingInBlock}'s rule), in order. */
export function outsideRingsInBlock(
  decls: readonly RingDeclaration[],
): OutsideRing[] {
  const last = (prop: string) => decls.findLast((d) => d.prop === prop);
  const offset = last("outline-offset");
  const side = offsetSide(offset?.value);
  const rings: OutsideRing[] = [];
  let outlineRing = false;
  for (const d of decls) {
    if (d.prop === "box-shadow") {
      const ring = ringLayerOf(d.value);
      if (ring !== undefined)
        rings.push({
          index: d.index,
          text: `box-shadow: ${ring}`,
          at: [d.index],
        });
    }
    const draws =
      (d.prop === "outline" && outlineDraws(d.value)) ||
      (d.prop === "outline-width" &&
        !d.value.includes("var(") &&
        widthOf(d.value.trim()) !== 0 &&
        last("outline-style")?.value.trim() !== "none");
    if (draws && side === "outside" && !outlineRing) {
      outlineRing = true;
      rings.push({
        index: d.index,
        text: `${d.prop}: ${d.value.trim()}${offset ? `; outline-offset: ${offset.value.trim()}` : " (no negative outline-offset)"}`,
        at: offset ? [d.index, offset.index] : [d.index],
      });
    }
  }
  if (outlineRing) return rings;
  // A positive offset alone moves an outline set elsewhere past the border —
  // unless this block's own outline draws nothing (`none`, transparent).
  const ownOutline = last("outline");
  if (ownOutline && !outlineDraws(ownOutline.value)) return rings;
  if (offset && side === "outside" && /[1-9]/.test(offset.value))
    rings.push({
      index: offset.index,
      text: `outline-offset: ${offset.value.trim()}`,
      at: [offset.index],
    });
  return rings.sort((x, y) => x.index - y.index);
}

// --- Tailwind class names ---------------------------------------------------

/**
 * A ring of non-zero width: `ring-2`, `ring-[3px]`. The bare `ring` (1px) is
 * left out: as a class token it is indistinguishable from the word in a
 * variant map (`{ ring: … }`).
 */
const RING_WIDTH = /^ring-((?!0$)\d+|\[\.?\d[^\]]*\])$/;
/** A ring offset of non-zero width: `ring-offset-2`, `ring-offset-[3px]`. */
const RING_OFFSET = /^ring-offset-((?!0$)\d+|\[\.?\d[^\]]*\])$/;
/**
 * An outline of non-zero width: `outline-2`, `outline-[3px]`. The bare
 * `outline` is left out: it is also the button variant `"outline"`.
 */
const OUTLINE_WIDTH = /^outline-((?!0$)\d+|\[\.?\d[^\]]*\])$/;
/**
 * A positive outline offset: `outline-offset-2`, `outline-offset-[3px]` — it
 * moves the element's outline (set by this class list or another) past the
 * border, as a positive `outline-offset` does in a stylesheet.
 */
const OUTSIDE_OUTLINE_OFFSET = /^outline-offset-((?!0$)\d+|\[\.?\d[^\]]*\])$/;
/** A negative outline offset: `-outline-offset-2`, `outline-offset-[-2px]`. */
const INSET_OUTLINE = /^(-outline-offset-\d+|outline-offset-\[-[^\]]+\])$/;
/** An arbitrary shadow: `shadow-[0_0_0_2px_var(--ring)]`. */
const ARBITRARY_SHADOW = /^shadow-\[(.+)\]$/;

/** A token's variant prefixes, split on the `:`s outside `[…]` / `(…)`. */
export function variantPrefixes(token: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === ":" && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  return parts;
}

/** The utility under a token's variants, `!` important markers dropped. */
function utilityOf(token: string): string {
  const parts = variantPrefixes(token);
  const offset = parts.reduce((n, p) => n + p.length + 1, 0);
  return token.slice(offset).replace(/^!+/, "").replace(/!+$/, "");
}

/**
 * The first token of one element's classes that draws a ring outside its box,
 * or `undefined`. The classes are judged together: `ring-inset` beside a
 * `ring-*` makes it an inset shadow, a negative `-outline-offset-*` beside an
 * `outline-*` draws it inside. Zero widths, colours, `outline-none` and the
 * app's `focus-ring*` / `state-ring*` utilities pass. The inset markers are
 * read whatever their variant (`hover:-outline-offset-2` counts for a resting
 * `outline-2`): a variant-blind read, kept simple on purpose.
 */
export function outsideRingClass(tokens: Iterable<string>): string | undefined {
  const list = [...tokens];
  const utilities = list.map(utilityOf);
  const insetOutline = utilities.some((u) => INSET_OUTLINE.test(u));
  const insetRing = utilities.includes("ring-inset");
  for (let i = 0; i < list.length; i++) {
    const u = utilities[i]!;
    if ((RING_WIDTH.test(u) || RING_OFFSET.test(u)) && !insetRing)
      return list[i];
    if (OUTLINE_WIDTH.test(u) && !insetOutline) return list[i];
    if (OUTSIDE_OUTLINE_OFFSET.test(u)) return list[i];
    const shadow = ARBITRARY_SHADOW.exec(u);
    if (shadow && ringLayerOf(shadow[1]!.replace(/_/g, " ")) !== undefined)
      return list[i];
  }
  return undefined;
}

// --- Stylesheets ------------------------------------------------------------

/** `src` with its comments blanked, newlines kept so indices still point at the source. */
function blankComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
}

/**
 * Every outside ring a stylesheet draws, each declaration of a block judged
 * (a second ring in a block is its own finding): a ring
 * `box-shadow`, an outline at a non-negative offset, or an `@apply` of
 * Tailwind classes that ring outside ({@link outsideRingClass}). Also reads a
 * bare declaration list (CSS held in a string: `"box-shadow: 0 0 0 2px red"`)
 * as one block.
 */
export function outsideRingsInCss(raw: string): OutsideRing[] {
  const src = blankComments(raw);
  const found: OutsideRing[] = [];
  const stack: RingDeclaration[][] = [[]];
  const applies: { tokens: string[]; index: number }[][] = [[]];
  let start = 0;
  const flush = (end: number) => {
    const text = src.slice(start, end);
    const lead = text.length - text.trimStart().length;
    const trimmed = text.trim();
    const index = start + lead;
    if (trimmed.startsWith("@apply")) {
      applies.at(-1)!.push({
        tokens: trimmed.slice("@apply".length).trim().split(/\s+/),
        index,
      });
      return;
    }
    const colon = trimmed.indexOf(":");
    if (colon <= 0) return;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    if (!/^-?[a-z][a-z-]*$/.test(prop)) return;
    stack.at(-1)!.push({
      prop,
      value: trimmed.slice(colon + 1).replace(/!important\s*$/, ""),
      index,
    });
  };
  const judge = () => {
    const decls = stack.pop()!;
    found.push(...outsideRingsInBlock(decls));
    // Every outside token of the block's @applies, judged together (an inset
    // marker anywhere in the block counts): take the first, drop it, again.
    const block = applies.pop()!;
    const tokens = block.flatMap((a) => a.tokens);
    for (;;) {
      const token = outsideRingClass(tokens);
      if (token === undefined) break;
      tokens.splice(tokens.indexOf(token), 1);
      const at = block.find((a) => a.tokens.includes(token))!;
      found.push({ index: at.index, text: `@apply ${token}`, at: [at.index] });
    }
  };
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quote) {
      if (ch === "\\")
        i++; // an escape: the next character is the string's
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth > 0) continue;
    else if (ch === "{") {
      stack.push([]);
      applies.push([]);
      start = i + 1;
    } else if (ch === ";") {
      flush(i);
      start = i + 1;
    } else if (ch === "}") {
      flush(i);
      if (stack.length > 1) judge();
      start = i + 1;
    }
  }
  flush(src.length);
  while (stack.length > 0) judge();
  return found.sort((a, b) => a.index - b.index);
}

// --- Vouching for a ring nothing clips --------------------------------------

/**
 * What CSS says over the ONE ring nothing clips, directly above (or before)
 * the declaration that draws it, with only whitespace between:
 *
 *   /* outside-ring: the panel floats over the page, where nothing clips it *\/
 *   box-shadow: 0 0 0 2px var(--popover);
 *
 * It vouches for that declaration and no other, so a ring added later to the
 * same stylesheet (or the same CSS string) is judged on its own — the
 * stylesheet's twin of `// eslint-disable-next-line ui-kit/no-outside-ring --
 * <why>`, which a CSS string cannot hold inside it.
 */
const MARKER = /\/\*\s*outside-ring:([\s\S]*?)\*\//g;

/** A CSS source's outside rings, judged against its markers. */
export interface CssRingVerdict {
  /** Rings no marker vouches for. */
  unvouched: OutsideRing[];
  /** Where a marker sits with no outside ring right under it (moved, or fixed since). */
  stale: number[];
  /** Where a marker vouches for a ring without saying why nothing clips it. */
  noReason: number[];
}

/** {@link outsideRingsInCss}, each ring checked for the marker directly before it. */
export function judgeCssRings(raw: string): CssRingVerdict {
  const markers = [...raw.matchAll(MARKER)].map((m) => ({
    index: m.index,
    end: m.index + m[0].length,
    reason: m[1]!.trim(),
    used: false,
  }));
  const unvouched: OutsideRing[] = [];
  for (const r of outsideRingsInCss(raw)) {
    const marker = markers.find((m) =>
      r.at.some((at) => m.end <= at && raw.slice(m.end, at).trim() === ""),
    );
    if (marker) marker.used = true;
    else unvouched.push(r);
  }
  return {
    unvouched,
    stale: markers.filter((m) => !m.used).map((m) => m.index),
    noReason: markers
      .filter((m) => m.used && m.reason === "")
      .map((m) => m.index),
  };
}
