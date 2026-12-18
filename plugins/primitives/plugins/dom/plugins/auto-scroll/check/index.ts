import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { join } from "node:path";
import type { Check } from "@plugins/framework/plugins/tooling/core";
import { grepCode } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
import { UNOWNED_REASONS } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/owned-mark/core";

const DOC = "plugins/primitives/plugins/dom/plugins/auto-scroll/CLAUDE.md";
const BEGIN = "<!-- unowned-scrollers:begin -->";
const END = "<!-- unowned-scrollers:end -->";

/** One row of the doc's table: `| \`<path>\` | \`<why>\` | … |`. */
function listed(doc: string): Map<string, Set<string>> | string {
  const at = doc.indexOf(BEGIN);
  const end = doc.indexOf(END);
  if (at < 0 || end < at) return `${DOC} has no ${BEGIN} … ${END} section`;
  const rows = new Map<string, Set<string>>();
  for (const line of doc.slice(at, end).split("\n")) {
    const m = /^\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|/.exec(line);
    if (!m) continue;
    const whys = rows.get(m[1]!) ?? new Set<string>();
    whys.add(m[2]!);
    rows.set(m[1]!, whys);
  }
  return rows;
}

/**
 * Every scroller declared NOT owned by the scroll owner — `unownedScroller(`,
 * `useUnownedScroller(` or `<Scroll unowned={{ why }}>` — is listed in
 * auto-scroll's CLAUDE.md ("Declared unowned scrollers") with its reason,
 * and every row there still has its declaration. The reason must be a
 * literal from the closed set at the call site, so the list is what runs.
 */
const check: Check = {
  id: "auto-scroll:unowned-listed",
  description:
    "Every scroller declared unowned by the scroll owner (unownedScroller / useUnownedScroller / <Scroll unowned>) is listed with its literal reason in auto-scroll's CLAUDE.md, and every listed one is still declared",
  outOfScope: ["test", "research"],
  async run(ctx) {
    const root = await getWorktreeRoot();
    const matches = await grepCode({
      root,
      pattern: /\b(useUnownedScroller|unownedScroller)\(|\bunowned=\{/,
      grepArg: "nownedScroller[(]|unowned=[{]",
      maskStrings: false,
    });
    const problems: string[] = [];
    const found = new Map<string, Set<string>>();
    const sources = new Map<string, string[]>();
    for (const m of matches) {
      if (!ctx.inScope(m.path)) continue;
      // A doc comment naming the API, or the API's own definition, is not a
      // declaration.
      if (/^\s*(\*|\/\/)|\bfunction\s+(use)?[uU]nownedScroller\b/.test(m.text))
        continue;
      let lines = sources.get(m.path);
      if (!lines) {
        lines = (await readFile(join(root, m.path), "utf8")).split("\n");
        sources.set(m.path, lines);
      }
      const text = lines.slice(m.line - 1, m.line + 3).join("\n");
      const why = /\bwhy:\s*"([^"]+)"/.exec(text)?.[1];
      const at = `${m.path}:${m.line}`;
      if (why === undefined) {
        problems.push(
          `${at}: write the reason as a literal \`why: "<reason>"\` in the declaration`,
        );
        continue;
      }
      if (!(why in UNOWNED_REASONS)) {
        problems.push(
          `${at}: "${why}" is not one of the reasons (${Object.keys(UNOWNED_REASONS).join(", ")})`,
        );
        continue;
      }
      const whys = found.get(m.path) ?? new Set<string>();
      whys.add(why);
      found.set(m.path, whys);
    }
    const rows = listed(await readFile(join(root, DOC), "utf8"));
    if (typeof rows === "string") return { ok: false, message: rows };
    for (const [path, whys] of found)
      for (const why of whys)
        if (!rows.get(path)?.has(why))
          problems.push(
            `${path}: declares a scroller unowned (${why}) not listed in ${DOC}`,
          );
    for (const [path, whys] of rows)
      for (const why of whys)
        if (!found.get(path)?.has(why))
          problems.push(
            `${DOC}: lists ${path} (${why}), which declares no such unowned scroller`,
          );
    if (problems.length === 0) return { ok: true };
    return {
      ok: false,
      message: problems.join("\n    "),
      hint: `Owning is the rule: own the scroller if you can. A declaration is listed in ${DOC} between ${BEGIN} and ${END}, one row per file and reason: | \`<path>\` | \`<why>\` | what it is |.`,
    };
  },
};

export default check;
