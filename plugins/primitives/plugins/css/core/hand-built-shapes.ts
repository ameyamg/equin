import type { SharedPart } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

/**
 * Shapes a shared part already draws, as feature code hand-builds them: a
 * grid (`Grid`), a sideways scroller (`Scroll axis="x"`) and a hover reveal
 * (`hover-reveal`). Read from a file's text — a stylesheet's declarations, or
 * a component's class strings and style keys — so a reader can ask "does this
 * file build one of these by hand?" without running it.
 *
 * One table, read by every check that asks: today
 * `css:local-part-tried-what-it-hand-builds` (a local part that hand-builds
 * one must say it tried that part); a feature-CSS layout check can read the
 * same `findHandBuiltShapes` and the same `part` names.
 */
export type HandBuiltShapeId = "grid" | "sideways-scroll" | "hover-reveal";

export interface HandBuiltShape {
  id: HandBuiltShapeId;
  /** The shape in words, for a message. */
  label: string;
  /** The shared part that draws it. */
  part: SharedPart;
  /** How the part is written, for a message. */
  spelling: string;
}

export const HAND_BUILT_SHAPES: Readonly<
  Record<HandBuiltShapeId, HandBuiltShape>
> = {
  grid: {
    id: "grid",
    label: "a grid",
    part: "primitives/css/grid",
    spelling: "<Grid>",
  },
  "sideways-scroll": {
    id: "sideways-scroll",
    label: "a sideways scroller",
    part: "primitives/css/scroll",
    spelling: '<Scroll axis="x">',
  },
  "hover-reveal": {
    id: "hover-reveal",
    label: "a hover reveal",
    part: "primitives/hover-reveal",
    spelling: "useHoverReveal() / hoverRevealGroup + hoverRevealTarget",
  },
};

/** One place a file hand-builds a shape. */
export interface HandBuiltShapeHit {
  shape: HandBuiltShapeId;
  /** 1-based line. */
  line: number;
  /** The text that built it (a declaration, a class). */
  text: string;
}

/** Every shape `text` hand-builds, first hit per shape, in shape order. */
export function findHandBuiltShapes(
  path: string,
  text: string,
): HandBuiltShapeHit[] {
  const hits = path.endsWith(".css")
    ? cssShapes(text)
    : /\.[cm]?[jt]sx?$/.test(path)
      ? sourceShapes(text)
      : [];
  const first = new Map<HandBuiltShapeId, HandBuiltShapeHit>();
  for (const h of hits) {
    const seen = first.get(h.shape);
    if (seen === undefined || h.line < seen.line) first.set(h.shape, h);
  }
  return (Object.keys(HAND_BUILT_SHAPES) as HandBuiltShapeId[]).flatMap(
    (id) => {
      const h = first.get(id);
      return h === undefined ? [] : [h];
    },
  );
}

interface CssDeclaration {
  property: string;
  value: string;
  line: number;
}

interface CssRule {
  /** The rule's selector list with its enclosing rules' (nesting, @media). */
  selectors: string[];
  declarations: CssDeclaration[];
}

/**
 * The style rules of a stylesheet, each with its declarations: a brace scan
 * (comments and strings blanked first, line numbers kept), enough to read
 * declarations and selectors — not a CSS parser.
 */
export function cssRules(css: string): CssRule[] {
  const src = css
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (s) =>
      s.replace(/[^\n]/g, "_"),
    );
  const rules: CssRule[] = [];
  const stack: CssRule[] = [];
  let buf = "";
  let bufLine = 1;
  let line = 1;
  const flushDeclaration = (): void => {
    const top = stack.at(-1);
    const m = /^\s*([-\w]+)\s*:([\s\S]*)$/.exec(buf);
    if (top !== undefined && m !== null) {
      const lead = /^\s*/.exec(buf)![0];
      top.declarations.push({
        property: m[1]!.toLowerCase(),
        value: m[2]!.trim().toLowerCase(),
        line: bufLine + (lead.match(/\n/g)?.length ?? 0),
      });
    }
  };
  for (const ch of src) {
    if (ch === "{") {
      const outer = stack.at(-1)?.selectors ?? [];
      const prelude = buf.trim();
      // An at-rule (@media, @supports, @keyframes) selects nothing itself.
      const own = prelude.startsWith("@")
        ? []
        : splitTopLevel(prelude).map((s) => s.trim());
      const selectors =
        own.length === 0
          ? outer
          : outer.length === 0
            ? own
            : own.flatMap((s) =>
                outer.map((o) =>
                  s.includes("&") ? s.replaceAll("&", o) : `${o} ${s}`,
                ),
              );
      const rule: CssRule = { selectors, declarations: [] };
      rules.push(rule);
      stack.push(rule);
      buf = "";
      bufLine = line;
    } else if (ch === "}") {
      flushDeclaration();
      stack.pop();
      buf = "";
      bufLine = line;
    } else if (ch === ";") {
      flushDeclaration();
      buf = "";
      bufLine = line;
    } else {
      buf += ch;
    }
    if (ch === "\n") line++;
  }
  return rules;
}

/** A selector list's selectors: split on the commas outside parentheses. */
function splitTopLevel(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of list) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const SCROLLS = /^(auto|scroll)\b/;

/**
 * Whether a rule's `display: grid` only centres its content: no tracks of its
 * own, its items placed at the centre. That is `Center`'s mechanic, not a
 * grid of cells, so it is no hand-built `Grid`.
 */
function onlyCentres(declarations: readonly CssDeclaration[]): boolean {
  return (
    !declarations.some((d) => d.property.startsWith("grid-template")) &&
    declarations.some(
      (d) =>
        (d.property === "place-items" || d.property === "place-content") &&
        d.value === "center",
    )
  );
}

/** Whether a selector shows or hides something under the hovered box. */
function revealsOnHover(selector: string): boolean {
  return /:(hover|focus-within)\)?\s*(>|\+|~|\s)\s*[^\s,{]/.test(selector);
}

function cssShapes(css: string): HandBuiltShapeHit[] {
  const hits: HandBuiltShapeHit[] = [];
  for (const rule of cssRules(css)) {
    for (const d of rule.declarations) {
      const text = `${d.property}: ${d.value}`;
      if (
        (d.property === "display" &&
          /^(inline-)?grid\b/.test(d.value) &&
          !onlyCentres(rule.declarations)) ||
        /^grid-template(-columns|-rows|-areas)?$/.test(d.property)
      ) {
        hits.push({ shape: "grid", line: d.line, text });
      }
      if (
        ((d.property === "overflow-x" || d.property === "overflow-inline") &&
          SCROLLS.test(d.value)) ||
        (d.property === "overflow" &&
          d.value.split(/\s+/).length === 2 &&
          SCROLLS.test(d.value)) ||
        (d.property === "scroll-snap-type" && /^(x|inline)\b/.test(d.value))
      ) {
        hits.push({ shape: "sideways-scroll", line: d.line, text });
      }
      if (
        (d.property === "opacity" || d.property === "visibility") &&
        rule.selectors.some(revealsOnHover)
      ) {
        hits.push({
          shape: "hover-reveal",
          line: d.line,
          text: `${rule.selectors.find(revealsOnHover)} { ${text} }`,
        });
      }
    }
  }
  return hits;
}

const SOURCE_PATTERNS: readonly [HandBuiltShapeId, RegExp][] = [
  ["grid", /\b(?:inline-grid|grid-cols-[\w[\]-]+|grid-rows-[\w[\]-]+)\b/],
  ["grid", /\bgridTemplate(?:Columns|Rows|Areas)?\s*:/],
  ["grid", /\bdisplay\s*:\s*["'](?:inline-)?grid["']/],
  ["sideways-scroll", /\boverflow-x-(?:auto|scroll)\b/],
  ["sideways-scroll", /\boverflowX\s*:\s*["'](?:auto|scroll)["']/],
  [
    "hover-reveal",
    /\bgroup-(?:hover|focus-within)(?:\/[\w-]+)?:(?:opacity-[\w[\]./-]+|visible|invisible)\b/,
  ],
];

function sourceShapes(text: string): HandBuiltShapeHit[] {
  const hits: HandBuiltShapeHit[] = [];
  // Comments name classes without building anything: blank them, keeping lines.
  const code = text
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/^\s*\/\/.*$/gm, "");
  code.split("\n").forEach((lineText, i) => {
    for (const [shape, re] of SOURCE_PATTERNS) {
      const m = re.exec(lineText);
      if (m !== null) hits.push({ shape, line: i + 1, text: m[0] });
    }
  });
  return hits;
}
