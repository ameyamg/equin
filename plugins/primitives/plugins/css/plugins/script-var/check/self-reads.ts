import {
  compoundTokens,
  cssVarReads,
  enclosingSelectors,
  selectorList,
  selectsPseudoElement,
  stripCssComments,
  subjectOf,
} from "./selectors";

/**
 * `script-var:self-reads`' per-file reading: where each `reach: "self"` var
 * is read, and — in the module that declares it — which elements write it.
 *
 * A self var is registered non-inherited, so it reads only on the element it
 * is written on. What a file alone can refuse is refused here (a
 * pseudo-element or child selector, an element of the declaring module that
 * reads the var without writing it); a stylesheet rule is judged in the
 * verdict, against the elements the declaring module writes it on.
 */

/** The self vars the repo declares: names, and families' prefixes. */
export interface SelfVars {
  names: readonly string[];
  prefixes: readonly string[];
}

/** A JSX element a self var is written on: what a selector can name it by. */
export interface Writer {
  at: string;
  tokens: string[];
}

export interface SelfReadsPart {
  /** Report lines a file alone decides. */
  problems: string[];
  /** Each stylesheet rule reading a self var, by its subject compound. */
  cssReads: { name: string; at: string; selector: string; tokens: string[] }[];
  /** Name (a family's as `<prefix>*`) → the elements it is written on. */
  writers: Record<string, Writer[]>;
  /** Names written on an element this check cannot name (`<file>:<line>` each). */
  unresolved: Record<string, string[]>;
}

export const emptyPart = (): SelfReadsPart => ({
  problems: [],
  cssReads: [],
  writers: {},
  unresolved: {},
});

export function lineOf(src: string, index: number): number {
  return src.slice(0, index).split("\n").length;
}

export function onCommentLine(src: string, index: number): boolean {
  const start = src.lastIndexOf("\n", index) + 1;
  return /^\s*(\/\/|\/\*|\*)/.test(src.slice(start, index));
}

/** The declared self var `name` is, as the check keys it, or null. */
export function selfKey(name: string, vars: SelfVars): string | null {
  if (vars.names.includes(name)) return name;
  const prefix = vars.prefixes.find((p) => name.startsWith(p));
  return prefix === undefined ? null : `${prefix}*`;
}

/** Every self-var read in `src` (`var(--x` and Tailwind's `-(--x)`). */
export function readsIn(
  src: string,
  vars: SelfVars,
): { index: number; key: string; name: string }[] {
  const out: { index: number; key: string; name: string }[] = [];
  for (const m of src.matchAll(/(?:var\(\s*|-\()(--[\w-]+)/g)) {
    const key = selfKey(m[1]!, vars);
    if (key !== null) out.push({ index: m.index, key, name: m[1]! });
  }
  return out;
}

/** A stylesheet's part: each rule reading a self var, a pseudo-element refused here. */
export function scanStylesheet(
  raw: string,
  rel: string,
  vars: SelfVars,
): SelfReadsPart {
  const part = emptyPart();
  const src = stripCssComments(raw);
  for (const read of cssVarReads(src, (n) => selfKey(n, vars) !== null)) {
    const key = selfKey(read.name, vars)!;
    const at = `${rel}:${lineOf(src, read.index)}`;
    const selectors = enclosingSelectors(read.preludes);
    if (selectors === "keyframes") continue;
    for (const complex of selectors.flatMap(selectorList)) {
      const subject = subjectOf(complex);
      if (selectsPseudoElement(subject)) {
        part.problems.push(
          `  ${at} — \`${complex}\` reads ${read.name} on a pseudo-element, which only inherits`,
        );
        continue;
      }
      part.cssReads.push({
        name: key,
        at,
        selector: complex,
        tokens: compoundTokens(subject),
      });
    }
  }
  return part;
}

/** Parts merged (associative: lists concatenated, maps merged by key). */
export function combineParts(parts: readonly SelfReadsPart[]): SelfReadsPart {
  const out = emptyPart();
  for (const p of parts) {
    out.problems.push(...p.problems);
    out.cssReads.push(...p.cssReads);
    for (const [k, v] of Object.entries(p.writers))
      (out.writers[k] ??= []).push(...v);
    for (const [k, v] of Object.entries(p.unresolved))
      (out.unresolved[k] ??= []).push(...v);
  }
  return out;
}

/**
 * The verdict's half: a stylesheet rule reading a self var must select an
 * element it is written on — its subject naming a class, attribute, id or
 * tag one writer carries literally. Skipped for a var written on an element
 * the check could not name (`unresolved`), or never written.
 */
export function judgeSelfReads(part: SelfReadsPart): string[] {
  const lines = [...part.problems];
  for (const read of part.cssReads) {
    if (part.unresolved[read.name] !== undefined) continue;
    const writers = part.writers[read.name] ?? [];
    if (writers.length === 0) continue;
    if (writers.some((w) => read.tokens.some((t) => w.tokens.includes(t))))
      continue;
    lines.push(
      `  ${read.at} — \`${read.selector}\` reads ${read.name} on an element it is not written on (written on ${writers.map((w) => w.at).join(", ")})`,
    );
  }
  return lines;
}
