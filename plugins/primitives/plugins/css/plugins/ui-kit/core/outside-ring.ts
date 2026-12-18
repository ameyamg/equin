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
 * syntax read cannot know what a variable holds. Nothing vouches for an
 * outside ring: each shape has its primitive ({@link RING_PRIMITIVES}).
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
      found.push({ index: at.index, text: `@apply ${token}` });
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

// --- No vouch ---------------------------------------------------------------

/**
 * Where an outside ring goes instead, one primitive per shape: what both
 * guards print. None of them is a vouch: each draws inside the box, or owns
 * the room it paints in, or is a named role whose being cut is part of the
 * shape.
 */
export const RING_PRIMITIVES = [
  "focus: nothing on a control (app.css's base ring); `focus-ring` on one that draws its own outline, `focus-ring-within` / `focus-ring-from` on a wrapper, `focus-border` / `focus-border-within` on a text field",
  "a state of the box the user sees (selected, current, failed): `state-ring` / `state-ring-thin` + `outline-<colour>` (`state-ring-gap` for a gap before the fill), on that box itself, through a prop if it is a component's",
  "a box around other content (a drop target round rows, a frame over an image): the box as a `<Ringed ring>` (css/ring), its ring over its children — `overContentRingCss` (css/ring/core) in CSS no component reaches",
  "a glow around something with no inside (a dot, a knob, a thin line, a round button): `<Halo>` / `haloElement` (css/halo), which reserves its spread as layout room",
  "a badge or dot cut out of what it overhangs: `cutout-thin` / `cutout-medium` / `cutout-regular` (ui-kit)",
  "a box dimming everything around it: `spotlight` (ui-kit)",
  'a floating panel\'s edge (popover, menu, sheet, dialog, floating chrome): its surface level\'s own border (`<Surface level="overlay" | "float">`), or a real `border` on bespoke chrome',
  "in a style or a stylesheet: an `inset` shadow, or an outline with a negative `outline-offset` (its width)",
] as const;

/** {@link RING_PRIMITIVES} as one message paragraph. */
export function ringPrimitivesText(): string {
  return `Draw it through the primitive for its shape — ${RING_PRIMITIVES.map((s, i) => `(${i + 1}) ${s}`).join("; ")}. There is no vouch: no eslint directive, inline rule config or comment lets an outside ring through.`;
}

/** The lint rule an inline directive may not name. */
export const OUTSIDE_RING_RULE = "ui-kit/no-outside-ring";

/**
 * Every ESLint comment in `src` that can switch {@link OUTSIDE_RING_RULE} off,
 * by where it starts: a directive naming it (`eslint-disable`, `-next-line`,
 * `-line`, `eslint-enable`) or an inline rule config naming it
 * (an `eslint` block comment setting the rule to "off" — or "warn", which the
 * type-check keeps no more than "off"). ESLint lets a directive silence the
 * rule that reports on it, so the lint cannot refuse its own disable: the
 * `ui-kit:no-outside-ring-disable` check does, from this.
 *
 * A blanket disable naming no rule (`eslint-disable`, `-next-line`, `-line`
 * with nothing before its ` -- ` reason) switches it off with every other
 * rule, so it counts too.
 *
 * Read from the text: a string holding such a comment's spelling is a false
 * finding (loud, never a pass).
 */
export function outsideRingDirectives(src: string): number[] {
  const out: number[] = [];
  const directive = String.raw`eslint-(?:disable|enable)(?:-next-line|-line)?\b`;
  const re = new RegExp(
    String.raw`\/\/\s*${directive}([^\n]*)|\/\*\s*${directive}([\s\S]*?)\*\/|\/\*\s*eslint\s([\s\S]*?)\*\/`,
    "g",
  );
  for (const m of src.matchAll(re)) {
    if (m[3] !== undefined) {
      // An inline config: `<rule>: <value>` pairs.
      const named = [...m[3].matchAll(/([^\s,:]+)\s*:/g)].map((r) => r[1]);
      if (named.includes(OUTSIDE_RING_RULE)) out.push(m.index);
      continue;
    }
    // Everything after a ` -- ` is the reason, never a rule.
    const rules = (m[1] ?? m[2]!).split(/\s--(?:\s|$)/)[0]!;
    const named = rules.split(/[\s,]+/).filter((r) => r !== "");
    // A disable naming no rule silences every rule, this one included.
    const blanket = named.length === 0 && /^\/[/*]\s*eslint-disable/.test(m[0]);
    if (blanket || named.includes(OUTSIDE_RING_RULE)) out.push(m.index);
  }
  return out;
}
