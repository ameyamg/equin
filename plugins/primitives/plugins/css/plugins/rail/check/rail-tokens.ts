// What counts as a rail token in a source file, and which files are counted.
// Pure text in, numbers out.

/** A rail utility class: the ramps, the named regions and the readers. */
const CLASS =
  /(?<![\w-])rail-(?:(?:x-|y-|owe-)?(?:none|2xs|xs|xsm|sm|smd|md|lg|xl|2xl|panel|document|pane|sidebar)|follow|bleed|band-region|band|rows|text-indent)(?![\w-])/g;
/** A rail variable, read or declared (`--rail-start`, `--rail-row-pad`, …). */
const VARIABLE = /(?<![\w-])--rail-[a-z][a-z-]*/g;
/** A class built from a step (`railClass({ x: "lg" })`). */
const BUILDER = /\brailClass\(/g;

/** Comments removed: prose about the rail is not a use of it. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

/** How many rail tokens a file's code holds. */
export function railTokenCount(text: string): number {
  const code = withoutComments(text);
  return (
    (code.match(CLASS)?.length ?? 0) +
    (code.match(VARIABLE)?.length ?? 0) +
    (code.match(BUILDER)?.length ?? 0)
  );
}

/** The check's id, and the id a plugin exempts its files from it by. */
export const RULE = "rail:tokens-only-shrink";

/** Whether a file is source the rail can be written in. */
export function isSource(path: string): boolean {
  return /\.(ts|tsx|css)$/.test(path);
}

/** One file whose count grew, or that is new with tokens. */
export interface Growth {
  path: string;
  before: number;
  after: number;
}

/**
 * The verdict of the ratchet: the totals, and the files that grew (what to
 * look at when the total did).
 */
export function compareCounts(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
): { before: number; after: number; grew: Growth[] } {
  const sum = (m: ReadonlyMap<string, number>) =>
    [...m.values()].reduce((a, b) => a + b, 0);
  const grew: Growth[] = [];
  for (const [path, n] of after) {
    const was = before.get(path) ?? 0;
    if (n > was) grew.push({ path, before: was, after: n });
  }
  grew.sort((a, b) => b.after - b.before - (a.after - a.before));
  return { before: sum(before), after: sum(after), grew };
}
