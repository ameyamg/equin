/**
 * The two class strings a `<Ringed>` caller writes, read at render: a ring's
 * colour ({@link ringClassFault}) and the box's own classes
 * ({@link ringHostFault}).
 *
 * Compensates for: a ring's colour must carry state variants
 * (`group-hover/x:ring-…`), which only a class string spells, and tsc cannot
 * read a class string; nor the box's `className`, which may say `static`
 * (task-1797557688-1yueza). Broken, both fail silently — a width or an inset
 * that fights the primitive's geometry, a ring spanning a far positioned
 * ancestor — so both throw.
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
 * The first token of a `<Ringed>` ring's `colour` that is not a ring colour (or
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

/**
 * Why a `<Ringed>` box's classes leave it unpositioned, or `undefined`: its
 * rings are full-bleed absolute layers, so a box made `static` (under any
 * variant) hands them the box of the nearest positioned ancestor instead.
 * Any other position (`absolute`, `sticky`, …) still contains them.
 */
export function ringHostFault(boxClass: string): string | undefined {
  for (const token of boxClass.split(/\s+/))
    if (utilityOf(token) === "static")
      return `\`${token}\` makes the box static, so its rings would span the nearest positioned ancestor — a ringed box is positioned`;
  return undefined;
}
