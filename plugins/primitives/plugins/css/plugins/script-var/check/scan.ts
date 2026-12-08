/**
 * Source scanning for `script-var:declarations`: every `defineScriptVar(…)` /
 * `defineScriptVarFamily(…)` call, read from its object literal.
 */

/**
 * The declaring calls. Not tied to the web barrel by type (a check may not
 * import `web/`) — rename them with the web exports.
 */
export const DECLARE = "defineScriptVar";
export const DECLARE_FAMILY = "defineScriptVarFamily";

export type VarDeclaration =
  | {
      ok: true;
      index: number;
      /** The var's name, or a family's prefix followed by `*`. */
      name: string;
      reach: "self" | "subtree";
    }
  | { ok: false; index: number; problem: string };

/** Whether the line holding `index` is a comment line (`//`, `/*`, ` * `). */
function onCommentLine(src: string, index: number): boolean {
  const start = src.lastIndexOf("\n", index) + 1;
  return /^\s*(\/\/|\/\*|\*)/.test(src.slice(start, index));
}

/**
 * Whether `index` sits inside a quoted string on its line (a description
 * naming the call): the line read from its start, quote by quote.
 */
function inStringLiteral(src: string, index: number): boolean {
  let open: string | null = null;
  for (let i = src.lastIndexOf("\n", index) + 1; i < index; i++) {
    const c = src[i]!;
    if (c === "\\") i++;
    else if (open === null && (c === '"' || c === "'" || c === "`")) open = c;
    else if (c === open) open = null;
  }
  return open !== null;
}

/** The text of the call's arguments, up to its matching `)`. */
function argumentsOf(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

/**
 * Every declaration in `src` (the definitions themselves and comment lines
 * aside). One whose name, reach or `why` is not a literal is returned as not
 * ok: the check cannot know what it declares.
 */
export function varDeclarations(src: string): VarDeclaration[] {
  const out: VarDeclaration[] = [];
  const re = new RegExp(`\\b(${DECLARE_FAMILY}|${DECLARE})\\(`, "g");
  for (const m of src.matchAll(re)) {
    if (onCommentLine(src, m.index) || inStringLiteral(src, m.index)) continue;
    const before = src.slice(Math.max(0, m.index - 20), m.index);
    if (/function\s+$/.test(before)) continue;
    const family = m[1] === DECLARE_FAMILY;
    const args = argumentsOf(src, m.index + m[0].length - 1);
    const key = family ? "prefix" : "name";
    const name = new RegExp(`\\b${key}:\\s*(["'\`])(--[\\w-]+)\\1`).exec(args);
    const reach = /\breach:\s*(["'`])(self|subtree)\1/.exec(args);
    if (name === null || reach === null) {
      out.push({
        ok: false,
        index: m.index,
        problem: `${key} and reach must be string literals (\`${key}: "--x", reach: "self"\`)`,
      });
      continue;
    }
    if (reach[2] === "subtree" && !/\bwhy:\s*(["'`])\S[\s\S]*?\1/.test(args)) {
      out.push({
        ok: false,
        index: m.index,
        problem: `${name[2]} reaches its subtree without a literal \`why\` (who below reads it)`,
      });
      continue;
    }
    out.push({
      ok: true,
      index: m.index,
      name: family ? `${name[2]}*` : name[2]!,
      reach: reach[2] as "self" | "subtree",
    });
  }
  return out;
}
