/**
 * The two rules a `<Ring>` caller could break without seeing it, each read
 * where it can be: the colour classes at render ({@link ringClassFault}), the
 * host when the ring is attached ({@link ringHostFault}).
 *
 * Compensates for: `<Ring>` is a child of a box it does not own, so its API
 * cannot make that box positioned, and `className` is a string tsc cannot
 * read (task-1797551618-jmv6p0). Broken, both fail silently — a ring
 * spanning a far positioned ancestor, a width or an inset that fights the
 * primitive's geometry — so both throw.
 */

/** A token's utility, its variant prefixes (`group-hover/x:`, `data-[a=b]:`) dropped. */
function utilityOf(token: string): string {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === ":" && depth === 0) start = i + 1;
  }
  return token.slice(start).replace(/^!+|!+$/g, "");
}

/** A ring utility that is not a colour: a width, the inset switch, an offset. */
const RING_GEOMETRY = /^ring(-inset|-offset(-.*)?|-\d.*|-\[\.?\d.*\])?$/;
/** An arbitrary value that can only be a colour: a `color:` hint (a literal
 *  colour is refused anyway, by no-hardcoded-colors). Anything else in
 *  brackets or parens (`[length:3px]`, `[calc(…)]`, `[var(--w)]`, `(--w)`)
 *  may be read as a width, so is refused. */
const ARBITRARY_COLOUR = /^color:.+$/;

/** A `ring-<x>` utility that names a colour: a palette name, or an arbitrary
 *  value that can only be a colour. */
function isColourValue(utility: string): boolean {
  const value = utility.slice("ring-".length);
  const arbitrary = /^\[(.*)\](\/.*)?$|^\((.*)\)(\/.*)?$/.exec(value);
  if (arbitrary === null) return true;
  return ARBITRARY_COLOUR.test(arbitrary[1] ?? arbitrary[3] ?? "");
}

/** Motion of the colour change: what a ring that fades in and out needs. */
const MOTION = /^(transition(-[a-z]+)?|duration-.+|ease-.+|delay-.+)$/;

/**
 * The first token of a `<Ring>`'s `className` that is not a ring colour (or
 * the transition that animates one), or `undefined`. A colour is `ring-<x>`
 * under any variants — `ring-primary/40`, `group-hover/cover:ring-border`,
 * `ring-transparent` — but never a width (`ring-2`, `ring-[3px]`), `ring-inset`
 * or `ring-offset-*`: the geometry is the primitive's.
 */
export function ringClassFault(className: string): string | undefined {
  for (const token of className.split(/\s+/)) {
    if (token === "") continue;
    const u = utilityOf(token);
    if (MOTION.test(u)) continue;
    if (u.startsWith("ring-") && !RING_GEOMETRY.test(u) && isColourValue(u))
      continue;
    return token;
  }
  return undefined;
}

/** What of the host's computed style decides whether it contains an absolute child. */
export type HostStyle = Pick<
  CSSStyleDeclaration,
  "position" | "transform" | "filter" | "contain" | "perspective"
>;

/** A static box that still contains absolute descendants (a transform, a
 *  filter, a perspective, layout or paint containment). */
function makesContainingBlock(host: HostStyle): boolean {
  return (
    host.transform !== "none" ||
    host.filter !== "none" ||
    host.perspective !== "none" ||
    /\b(layout|paint|strict|content)\b/.test(host.contain)
  );
}

/**
 * Why the box a ring is attached in cannot hold it, or `undefined`: a ring is
 * a full-bleed absolute layer, so its parent must be positioned — a static
 * parent (one that is no containing block either) hands it the box of the
 * nearest positioned ancestor instead. Judged
 * only where the ring's own styles apply (it computes `absolute`): where no
 * stylesheet is loaded (jsdom) every box reads static and nothing is laid out.
 */
export function ringHostFault(
  ringPosition: string,
  host: HostStyle,
): string | undefined {
  if (ringPosition !== "absolute") return undefined;
  return host.position === "static" && !makesContainingBlock(host)
    ? "its parent is `position: static`, so the ring spans the nearest positioned ancestor instead — give the box `relative` (or any position)"
    : undefined;
}
