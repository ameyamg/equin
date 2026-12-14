/**
 * A card's figure: one small inline SVG drawing (or a few side by side), coloured by the theme's
 * variables (`--ink --muted --line --fill --far --accent --surface --good
 * --bad`, mapped by the face's CSS) so it follows light and dark — or by
 * fixed colours where the thing drawn has its own (a flag).
 *
 * The page draws it as markup, so what it may hold is an allow-list checked
 * on every write and again before it is drawn: shapes, text and groups with
 * presentational attributes, each value written in a closed grammar (plain
 * characters, no `&` reference, no function but the colour and transform
 * ones), `class` one of the face's two label styles and `style` only paint
 * declarations — so nothing is fetched, run, linked or placed outside the
 * figure; no comment or processing instruction.
 */

const ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "title",
]);

const ATTRIBUTES = new Set([
  "xmlns",
  "viewBox",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "dx",
  "dy",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "transform",
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "opacity",
  "text-anchor",
  "dominant-baseline",
  "font-size",
  "font-weight",
  "font-style",
  "class",
  "style",
]);

/**
 * Every attribute value's characters: no `&` (a character reference would
 * spell what the checks below refuse — `u&#114;l(`), no `\\`, quote, `:`,
 * `;`, `<` or `>`.
 */
const VALUE_CHARS_RE = /^[A-Za-z0-9\s.,%#()+\-_/]*$/;
/** The functions a value may call: colours and transforms. Never `url`, `image-set`, … */
const FUNCTIONS = new Set([
  "var",
  "color-mix",
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "translate",
  "rotate",
  "scale",
  "matrix",
  "skewX",
  "skewY",
]);
const FUNCTION_RE = /([A-Za-z][\w-]*)\s*\(/g;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
/** The label styles the face's CSS draws: `k` (key, ink, bold) and `a` (accent, bold). */
const CLASSES = new Set(["k", "a"]);
/** The declarations `style` may hold: paint and text only (no position, size or image). */
const STYLE_PROPERTIES = new Set([
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-opacity",
  "opacity",
  "font-weight",
  "font-style",
  "text-anchor",
]);

/** Why one value is not written in the figure grammar, or null. */
function valueProblem(value: string): string | null {
  if (!VALUE_CHARS_RE.test(value))
    return "may hold only letters, digits, spaces and . , % # ( ) + - _ /";
  for (const f of value.matchAll(FUNCTION_RE))
    if (!FUNCTIONS.has(f[1]!))
      return `may not call ${f[1]}() (allowed: ${[...FUNCTIONS].join(", ")})`;
  return null;
}

/** Why one attribute is not allowed, or null. */
function attributeProblem(name: string, value: string): string | null {
  if (!ATTRIBUTES.has(name)) return "is not allowed in a figure";
  if (name === "xmlns")
    return value === SVG_NAMESPACE ? null : `may only be ${SVG_NAMESPACE}`;
  if (name === "class") {
    const bad = value.split(/\s+/).find((c) => c !== "" && !CLASSES.has(c));
    return bad === undefined
      ? null
      : `may only name the label styles k and a (not "${bad}")`;
  }
  if (name !== "style") return valueProblem(value);
  for (const decl of value.split(";")) {
    if (decl.trim() === "") continue;
    const colon = decl.indexOf(":");
    const prop = decl.slice(0, colon).trim();
    if (colon < 0 || !STYLE_PROPERTIES.has(prop))
      return `may only set ${[...STYLE_PROPERTIES].join(", ")} (not "${decl.trim()}")`;
    const problem = valueProblem(decl.slice(colon + 1).trim());
    if (problem !== null) return `${prop} ${problem}`;
  }
  return null;
}

const TAG_RE =
  /<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z][\w:-]*\s*=\s*"[^"<>]*")*)\s*(\/?)>/y;
const TAG_START_RE = /<(?=[A-Za-z/!?])/g;
const ATTR_RE = /([A-Za-z][\w:-]*)\s*=\s*"([^"]*)"/g;

/** Why `svg` is not a figure the page may draw, or null when it is one. */
export function figureProblem(svg: string): string | null {
  const open: string[] = [];
  let roots = 0;
  let i = 0;
  while (i < svg.length) {
    // A `<` before a space, digit or symbol is text (`p < 0`), as the
    // browser's parser reads it; one before a letter, `/`, `!` or `?` is a tag.
    TAG_START_RE.lastIndex = i;
    const lt = TAG_START_RE.exec(svg)?.index ?? -1;
    const text = svg.slice(i, lt === -1 ? svg.length : lt);
    if (text.trim() !== "" && open.length === 0)
      return "text outside the <svg> element";
    if (lt === -1) break;
    TAG_RE.lastIndex = lt;
    const m = TAG_RE.exec(svg);
    if (m === null)
      return `not an allowed tag at "${svg.slice(lt, lt + 24)}" (no comments, doctypes or unquoted attributes)`;
    const [whole, closing, name, attrs, selfClosing] = m;
    if (!ELEMENTS.has(name!))
      return `<${name}> is not allowed in a figure (allowed: ${[...ELEMENTS].join(", ")})`;
    if (closing === "/") {
      if (attrs !== "" || selfClosing === "/")
        return `a malformed closing tag </${name}>`;
      if (open.pop() !== name) return `</${name}> closes nothing open`;
    } else {
      for (const a of attrs!.matchAll(ATTR_RE)) {
        const problem = attributeProblem(a[1]!, a[2]!);
        if (problem !== null)
          return `the attribute ${a[1]} on <${name}> ${problem}`;
      }
      if (open.length === 0) {
        if (name !== "svg")
          return "a figure is <svg> elements (side by side when several)";
        roots++;
      }
      if (selfClosing !== "/") open.push(name!);
      else if (open.length === 0) return "the <svg> element is empty";
    }
    i = lt + whole!.length;
  }
  if (open.length > 0) return `<${open.at(-1)}> is never closed`;
  if (roots === 0) return "no <svg> element";
  return null;
}

/** The theme variables a figure is coloured by, in its source's names. */
export const FIGURE_VARIABLES = [
  "ink",
  "muted",
  "line",
  "fill",
  "far",
  "accent",
  "surface",
  "good",
  "bad",
] as const;

const FIGURE_VAR_RE = new RegExp(
  `var\\(--(${FIGURE_VARIABLES.join("|")})(?=\\s*[,)])`,
  "g",
);

/**
 * The figure as the page draws it: each of its variables renamed into the
 * face's own namespace (`var(--ink)` → `var(--fig-ink)`), since `--muted`
 * and `--accent` are already the theme's tokens with another meaning. The
 * face's CSS sets `--fig-*` from the theme.
 */
export function figureMarkup(svg: string): string {
  return svg.replace(FIGURE_VAR_RE, "var(--fig-$1");
}
