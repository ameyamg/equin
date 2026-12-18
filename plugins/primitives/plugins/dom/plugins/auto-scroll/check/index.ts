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
      if (why === "test-control" && !/(^|\/)exhibits\//.test(m.path)) {
        // No flaw: the owner off is a test-only control; a reason string is
        // the one place left that could spell it in product code.
        problems.push(
          `${at}: "test-control" is an e2e baseline — only an exhibit (an exhibits/ folder) may declare it, never product code`,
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

/** Tailwind vertical-scroll classes (`overflow-auto`, `overflow-y-scroll`,
 *  variants and arbitrary-child selectors included) and style objects. */
const TS_SCROLLER =
  /(?<![\w-])overflow(-y)?-(auto|scroll)\b|\boverflowY\s*:\s*["'](auto|scroll)["']|\bstyle=\{\{[^}]*\boverflow\s*:\s*["'](auto|scroll)["']/;
/** What makes a file's scroller the owner's, or declared: the owner's hook,
 *  a declaration, or the room `<Scroll>` renders. */
const TS_OWNED =
  /\b(useScrollOwner|unownedScroller|useUnownedScroller)\(|\bOwnedScrollRoom\b/;
const CSS_SCROLLER = /\boverflow(-y)?\s*:\s*(auto|scroll)\b/;
const PLUGIN_OWNED =
  /\b(useScrollOwner|unownedScroller|useUnownedScroller)\(|<Scroll\b/;

/** The plugin folder a file belongs to: the path up to its last `plugins/<name>`. */
function pluginOf(path: string): string {
  const m = /^(.*plugins\/[^/]+)\//.exec(path);
  return m ? m[1]! : path;
}

/**
 * No flaw: `overflow: auto` is plain CSS; no API can take that spelling away
 * from a class string or a stylesheet. So the rule is held where it is
 * written: a vertical scroller spelled outside `<Scroll>` sits in a file that
 * owns it (`useScrollOwner`) or declares it (`unownedScroller`), and a
 * stylesheet's scroller in a plugin that does either or draws a `<Scroll>`
 * (a class cannot be tied to its element statically — the runtime
 * `UnownedScrollWatch` reports one that moves unowned). The rule, not a list:
 * any new file is judged. Coarse by design: a file passes whole once it owns
 * or declares one scroller, and `overflow-x-auto` (whose overflow-y computes
 * to auto as well) is read as the sideways scroller it says it is — both
 * left to the runtime watch.
 */
const verticalScrollers: Check = {
  id: "auto-scroll:vertical-scrollers",
  description:
    "Every vertical scroller is the scroll owner's: a class or style spelling overflow(-y) auto/scroll sits in a file calling useScrollOwner / unownedScroller (or rendering OwnedScrollRoom), and a stylesheet's in a plugin that owns, declares or draws a <Scroll>",
  outOfScope: ["test", "e2e", "research"],
  exemptable: {
    "auto-scroll:vertical-scrollers":
      "a vertical scroller written outside <Scroll> that no scroll owner holds and no declaration lists (a page that is not the app: a sidequest, a standalone document)",
  },
  async run(ctx) {
    const root = await getWorktreeRoot();
    const problems: string[] = [];
    const exempt = await ctx.exempt("auto-scroll:vertical-scrollers");
    const skip = (path: string) => exempt.skips(path);
    const tsHits = await grepCode({
      root,
      pattern: TS_SCROLLER,
      grepArg: "overflow",
      maskStrings: false,
    });
    const fileText = new Map<string, string>();
    const read = async (path: string) => {
      let text = fileText.get(path);
      if (text === undefined) {
        text = await readFile(join(root, path), "utf8");
        fileText.set(path, text);
      }
      return text;
    };
    for (const m of tsHits) {
      if (skip(m.path)) continue;
      if (TS_OWNED.test(await read(m.path))) continue;
      problems.push(
        `${m.path}:${m.line}: a vertical scroller outside <Scroll> that nothing owns or declares — ${m.text.trim().slice(0, 120)}`,
      );
    }
    const cssHits = await grepCode({
      root,
      pattern: CSS_SCROLLER,
      grepArg: "overflow",
      maskStrings: false,
      pathspecs: ["*.css"],
    });
    const pluginOwns = new Map<string, boolean>();
    for (const m of cssHits) {
      if (skip(m.path)) continue;
      const plugin = pluginOf(m.path);
      let owns = pluginOwns.get(plugin);
      if (owns === undefined) {
        const hits = await grepCode({
          root,
          pattern: PLUGIN_OWNED,
          grepArg: "useScrollOwner|nownedScroller|<Scroll",
          pathspecs: [`${plugin}/*.ts`, `${plugin}/*.tsx`],
        });
        owns = hits.length > 0;
        pluginOwns.set(plugin, owns);
      }
      if (!owns)
        problems.push(
          `${m.path}:${m.line}: a stylesheet scroller in a plugin that neither owns, declares nor draws a <Scroll>`,
        );
    }
    if (problems.length === 0) return { ok: true };
    return {
      ok: false,
      message: problems.join("\n    "),
      hint: "Draw the scroller with <Scroll> (owned by default), or call useScrollOwner(el) on it; if the owner cannot serve it, declare it (unownedScroller, or the unowned prop of <Scroll>) and list it in auto-scroll's CLAUDE.md. A sideways scroller spells overflow-x-auto: its overflow-y computes to auto too, so the check cannot tell it from a vertical one by its class; a box with no bounded height never scrolls vertically, and one that does is reported at run time (UnownedScrollWatch).",
    };
  },
};

export default [check, verticalScrollers];
