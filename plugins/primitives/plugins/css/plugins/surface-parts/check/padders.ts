// Which `@utility` blocks of a stylesheet pad on the inline axis, and which of
// those say nothing, on a side they pad, about the surface parts' step-out
// distances. Pure text in, names out.
//
// A block answers for a side in one of two ways:
//   - it RESETS: `--part-out-fill-<side>: 0px; --part-out-edge-<side>: 0px`
//     (a padder that is no region);
//   - it PUBLISHES: `--part-out-fill-<side>: 0px;
//     --part-out-edge-<side>: var(--rail-<side>)` (a rail region class: its
//     box is a region, and its distance is the rail it declares). No other
//     value passes, so a publication cannot name a number of its own.

type Side = "start" | "end";
const SIDES: readonly Side[] = ["start", "end"];

/** `/* … *​/` comments removed, so prose about padding is not a declaration. */
function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** One rule block: its own declarations, nested blocks left out. */
interface Block {
  declarations: string;
}

/** Every `@utility <name> { … }`, as its own block followed by each nested one. */
function utilities(css: string): { name: string; blocks: Block[] }[] {
  const out: { name: string; blocks: Block[] }[] = [];
  const head = /@utility\s+([\w.-]+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = head.exec(css)) !== null) {
    const blocks: Block[] = [];
    // A stack of open blocks; text between braces belongs to the innermost.
    const open: Block[] = [{ declarations: "" }];
    let i = head.lastIndex;
    for (; i < css.length && open.length > 0; i++) {
      const ch = css[i]!;
      if (ch === "{") {
        // The selector text read so far is not a declaration of the parent.
        const parent = open[open.length - 1]!;
        const cut = parent.declarations.lastIndexOf(";") + 1;
        parent.declarations = parent.declarations.slice(0, cut);
        open.push({ declarations: "" });
      } else if (ch === "}") {
        blocks.push(open.pop()!);
      } else {
        open[open.length - 1]!.declarations += ch;
      }
    }
    out.push({ name: m[1]!, blocks });
    head.lastIndex = i;
  }
  return out;
}

/** A length that insets nothing (`0`, `0px`, …). */
function isZero(part: string): boolean {
  return /^0(px|rem|em)?$/.test(part);
}

/** A value split on top-level spaces (a `calc(a + b)` is one part). */
function parts(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of value.trim()) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur !== "") out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur !== "") out.push(cur);
  return out;
}

/** The inline sides a block moves its content in on. Left is the start side:
 *  the stylesheet is written for left-to-right, like the parts. */
function paddedSides(block: Block): Set<Side> {
  const sides = new Set<Side>();
  for (const decl of block.declarations.split(";")) {
    const m =
      /^\s*padding(-inline(?:-start|-end)?|-left|-right)?\s*:\s*(.+?)\s*$/s.exec(
        decl,
      );
    if (m === null) continue;
    const prop = m[1] ?? "";
    const v = parts(m[2]!);
    // The start and end parts of each shorthand, by how many values it has.
    let start: string | undefined;
    let end: string | undefined;
    if (prop === "") {
      // padding: all | block inline | top inline bottom | top right bottom left
      end = v[1] ?? v[0];
      start = v[3] ?? end;
    } else if (prop === "-inline") {
      start = v[0];
      end = v[1] ?? v[0];
    } else if (prop === "-inline-start" || prop === "-left") start = v[0];
    else end = v[0];
    if (start !== undefined && !isZero(start)) sides.add("start");
    if (end !== undefined && !isZero(end)) sides.add("end");
  }
  return sides;
}

/** Whether a block declares `name` with one of `values`. */
function declares(block: Block, name: string, values: string[]): boolean {
  return block.declarations.split(";").some((decl) => {
    const i = decl.indexOf(":");
    if (i < 0) return false;
    return (
      decl.slice(0, i).trim() === name &&
      values.includes(
        decl
          .slice(i + 1)
          .trim()
          .replace(/\s+/g, " "),
      )
    );
  });
}

/** Whether a block resets or publishes the step-out distances of a side. */
function answersFor(block: Block, side: Side): boolean {
  return (
    declares(block, `--part-out-fill-${side}`, ["0px"]) &&
    declares(block, `--part-out-edge-${side}`, ["0px", `var(--rail-${side})`])
  );
}

/** Whether a block moves its content in on the inline axis. */
function padsInline(block: Block): boolean {
  return paddedSides(block).size > 0;
}

/**
 * The `@utility` names holding a block that pads a side of the inline axis
 * without resetting or publishing that side's step-out distances IN THAT SAME
 * BLOCK: a padding in `&[data-inline] { … }` is answered for there, where it
 * applies.
 */
export function paddersWithoutReset(css: string): string[] {
  return utilities(withoutComments(css))
    .filter(({ blocks }) =>
      blocks.some((block) => {
        const padded = paddedSides(block);
        return SIDES.some(
          (side) => padded.has(side) && !answersFor(block, side),
        );
      }),
    )
    .map(({ name }) => name);
}

/** How many `@utility` blocks pad on the inline axis at all. */
export function padderCount(css: string): number {
  return utilities(withoutComments(css)).filter(({ blocks }) =>
    blocks.some(padsInline),
  ).length;
}
