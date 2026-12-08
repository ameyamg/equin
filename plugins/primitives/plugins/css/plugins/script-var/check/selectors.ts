/**
 * Selector reading for `script-var:self-reads`: which element a CSS rule or a
 * Tailwind class styles, relative to the element its selector names last.
 *
 * Only the SUBJECT matters here — the last compound of a complex selector,
 * the element the declaration lands on. A `reach: "self"` var is registered
 * non-inherited, so it reads only on the element it is written on: a subject
 * that is a pseudo-element (which only inherits) or another element (a
 * descendant, a sibling) reads the var's fallback.
 */

/** Blank CSS comments, keeping newlines so line numbers still point at the source. */
export function stripCssComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
}

/**
 * `s` cut at the characters `isCut` accepts outside brackets, parentheses
 * and quotes; empty pieces dropped.
 */
function splitTopLevel(s: string, isCut: (c: string) => boolean): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "\\") {
      i++;
      continue;
    }
    if (quote !== null) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && isCut(c)) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((p) => p.trim()).filter((p) => p !== "");
}

/** A selector list's complex selectors. */
export function selectorList(sel: string): string[] {
  return splitTopLevel(sel, (c) => c === ",");
}

/** A complex selector's compounds, in order (combinators dropped). */
export function compoundsOf(complex: string): string[] {
  return splitTopLevel(complex, (c) => /[\s>+~]/.test(c));
}

/** The compound a complex selector styles: its last. */
export function subjectOf(complex: string): string {
  return compoundsOf(complex).at(-1) ?? "";
}

/** `s` with every `(…)` argument emptied (balanced; quotes skipped). */
function withoutArguments(s: string): string {
  let out = "";
  let depth = 0;
  for (const c of s) {
    if (c === ")") depth--;
    if (depth === 0) out += c;
    if (c === "(") depth++;
  }
  return out;
}

/** Whether a compound selects a pseudo-element (`::before`, legacy `:after`). */
export function selectsPseudoElement(compound: string): boolean {
  return /::[\w-]|:(before|after|first-line|first-letter)(?![\w-])/.test(
    withoutArguments(compound),
  );
}

/**
 * What a compound requires of its element, as tokens comparable with a JSX
 * element's (`elementTokens` in ./self-reads.ts): `.class`, `[attr`, `#id`
 * and the type selector. Negated and relational arguments (`:not()`,
 * `:has()`) say nothing the element carries, so they are left out;
 * `:is()` / `:where()` arguments are kept.
 */
export function compoundTokens(compound: string): string[] {
  let s = compound;
  for (;;) {
    const m = /:(not|has)\(/.exec(s);
    if (m === null) break;
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let close = s.length;
    for (let i = open; i < s.length; i++) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")" && --depth === 0) {
        close = i;
        break;
      }
    }
    s = s.slice(0, m.index) + s.slice(close + 1);
  }
  const out = new Set<string>();
  for (const m of s.matchAll(/\.((?:\\.|[\w-])+)/g))
    out.add(`.${m[1]!.replace(/\\(.)/g, "$1")}`);
  for (const m of s.matchAll(/\[\s*([\w-]+)/g)) out.add(`[${m[1]}`);
  for (const m of s.matchAll(/#([\w-]+)/g)) out.add(`#${m[1]}`);
  const type = /^([a-z][\w-]*)/.exec(s);
  if (type !== null) out.add(type[1]!);
  return [...out];
}

/** Tailwind variants that move a utility onto another element than its own. */
const ELSEWHERE_VARIANTS = new Set([
  "before",
  "after",
  "placeholder",
  "file",
  "marker",
  "selection",
  "first-letter",
  "first-line",
  "backdrop",
  "details-content",
  "*",
  "**",
]);

/**
 * Why a Tailwind class token styles another element than the one carrying
 * it, or null: a pseudo-element or child variant (`before:`, `*:`), or an
 * arbitrary variant whose subject is not `&` (`[&_.x]:`, `[&>li]:`,
 * `[&::after]:`). State and ancestor variants (`hover:`, `group-hover:`,
 * `[.dark_&]:`, `data-[x]:`) style the element itself.
 */
export function elsewhereVariant(token: string): string | null {
  const parts = splitTopLevel(token, (c) => c === ":");
  for (const v of parts.slice(0, -1)) {
    if (ELSEWHERE_VARIANTS.has(v)) return `${v}:`;
    if (!v.startsWith("[") || !v.endsWith("]")) continue;
    const body = v
      .slice(1, -1)
      .replace(/(?<!\\)_/g, " ")
      .trim();
    if (body.startsWith("@") || !body.includes("&")) continue;
    const subject = subjectOf(body);
    if (!subject.includes("&") || selectsPseudoElement(subject)) return `${v}:`;
  }
  return null;
}

/**
 * The class-like token around `index` in script text: the run of characters
 * up to whitespace, a quote, a backtick or a brace on either side.
 */
export function tokenAround(src: string, index: number): string {
  const stop = /[\s"'`{}]/;
  let a = index;
  while (a > 0 && !stop.test(src[a - 1]!)) a--;
  let b = index;
  while (b < src.length && !stop.test(src[b]!)) b++;
  return src.slice(a, b);
}

/**
 * The selectors a CSS declaration at `index` applies to, from the blocks
 * enclosing it (nesting resolved: `&` replaced by the parent, else a
 * descendant of it; `@media` / `@supports` / `@layer` … transparent; an
 * `@utility x` is `.x`). `"keyframes"` inside a `@keyframes` — the animated
 * element, which the text cannot name. `[":root"]` at the top level.
 */
export function enclosingSelectors(
  preludes: readonly string[],
): string[] | "keyframes" {
  let ctx: string[] | null = null;
  for (const p of preludes) {
    if (p.startsWith("@")) {
      if (/^@(-[\w]+-)?keyframes\b/.test(p)) return "keyframes";
      const utility = /^@utility\s+([\w-]+)/.exec(p);
      if (utility !== null) ctx = [`.${utility[1]}`];
      continue;
    }
    const list = selectorList(p);
    ctx =
      ctx === null
        ? list
        : ctx.flatMap((parent) =>
            list.map((child) =>
              child.includes("&")
                ? child.replaceAll("&", parent)
                : `${parent} ${child}`,
            ),
          );
  }
  return ctx ?? [":root"];
}

/**
 * Each `var(--x…)` read of a name `wanted` accepts in a stylesheet, with the
 * block preludes enclosing it (outermost first). `src` is comment-stripped.
 */
export function cssVarReads(
  src: string,
  wanted: (name: string) => boolean,
): { index: number; name: string; preludes: string[] }[] {
  const reads = [...src.matchAll(/var\(\s*(--[\w-]+)/g)].filter((m) =>
    wanted(m[1]!),
  );
  if (reads.length === 0) return [];
  const out: { index: number; name: string; preludes: string[] }[] = [];
  const stack: string[] = [];
  let segment = 0;
  let next = 0;
  let quote: string | null = null;
  for (let i = 0; i < src.length && next < reads.length; i++) {
    const c = src[i]!;
    if (i === reads[next]!.index) {
      out.push({ index: i, name: reads[next]![1]!, preludes: [...stack] });
      next++;
    }
    if (c === "\\") {
      i++;
      continue;
    }
    if (quote !== null) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "{") {
      stack.push(src.slice(segment, i).trim());
      segment = i + 1;
    } else if (c === "}") {
      stack.pop();
      segment = i + 1;
    } else if (c === ";") segment = i + 1;
  }
  return out;
}
