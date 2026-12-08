import { foldRepoFiles } from "@plugins/plugin-meta/plugins/plugin-records/core";
import { defineFoldCheck } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import { APP_STYLESHEET_PATH } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { varDeclarationsFold } from "./declarations.scan";
import { scriptVarsCss } from "./scan";
import { judgeSelfReads } from "./self-reads";
import { selfReadsFold } from "./self-reads.scan";

/**
 * Every `self` var is declared non-inherited by app.css's SCRIPT-VARS block,
 * exactly the `@property` rules `scriptVarsCss` derives from the `self`
 * declarations: static, so no script registration ever restyles the whole
 * document (`CSS.registerProperty` at a var's first write did, mid-gesture).
 *
 * Every script-written CSS custom property is declared once, readably:
 * `defineScriptVar({ name: "--x", reach })` (primitives/css/script-var) with
 * a literal name and reach, and a literal `why` on a `subtree` var.
 *
 * One declaration per name, because the reach is a property of the NAME in
 * the page: a `self` var is declared non-inherited for the whole document,
 * so a second declaration of it as `subtree` would silently stop reaching
 * its readers. Literal, because this check reads them from the source.
 */

/** A runtime folder's script, where vars are declared (not check/, lint/, e2e/). */
const RUNTIME_SOURCE = /\/(web|core|shared|exhibits)\/.*\.tsx?$/;

const declarations = defineFoldCheck({
  id: "script-var:declarations",
  // INPUT-KEYED: the verdict is a function of the listed files' bytes and of
  // the listing under plugins/ — both replayed on the next run.
  inputKeyed: true,
  description:
    "Every script-written CSS custom property is declared once with defineScriptVar, its name, reach and (for a subtree var) why written as literals",
  context: () => null,
  files: (repo) =>
    repo
      .under("plugins")
      .filter(
        (p) =>
          p === APP_STYLESHEET_PATH ||
          (RUNTIME_SOURCE.test(p) && !/\.test\.tsx?$/.test(p)),
      ),
  facts: () => null,
  fold: varDeclarationsFold,
  verdict({ declared, self, unreadable, stylesheet }) {
    const twice = Object.entries(declared)
      .filter(([, ats]) => ats.length > 1)
      .map(([name, ats]) => `  ${name}: ${ats.join(", ")}`);
    const lines = [...unreadable, ...twice];
    const want = scriptVarsCss(self);
    const got = stylesheet[0]?.block ?? null;
    if (lines.length === 0 && got !== want)
      return {
        ok: false,
        message:
          got === null
            ? `${APP_STYLESHEET_PATH}: the SCRIPT-VARS block (the self vars' @property rules) is missing`
            : `${APP_STYLESHEET_PATH}: the SCRIPT-VARS block is out of step with the self vars declared`,
        hint: `Replace the block between the SCRIPT-VARS markers with exactly:\n${want}`,
      };
    if (lines.length === 0) return { ok: true };
    return {
      ok: false,
      message: `Script-written CSS vars declared unreadably or more than once:\n${lines.join("\n")}`,
      hint:
        'Declare each var once, with literals — `defineScriptVar({ name: "--x", reach: "self" })`, ' +
        'or `reach: "subtree", why: "…"` — in its owner\'s module, and export the handle to ' +
        "another plugin that writes it. See plugins/primitives/plugins/css/plugins/script-var.",
    };
  },
});

/** What becomes a stylesheet or writes a var: plugin CSS and runtime script. */
const READ_SOURCE = /\/(web|core|shared|exhibits)\/.*\.(css|tsx?)$/;

/**
 * A `reach: "self"` var is read only on the element it is written on. It is
 * registered non-inherited, so anywhere else — a descendant, a sibling, a
 * `::before` (pseudo-elements only inherit) — `var()` silently reads its
 * fallback: the lyrics-hud halo var, written on a sibling of its reader,
 * never showed.
 *
 * No flaw: a stylesheet or a class string names a custom property by its
 * text, which the handle cannot reach, so where it is read can only be
 * checked. What is refused:
 *
 * - a stylesheet rule reading it whose subject is a pseudo-element, or names
 *   no class, attribute, id or tag the elements it is written on carry
 *   literally (each write is tied to its JSX element: a `.style()` in the
 *   element's `style`, a `.set()` on a ref the element takes);
 * - a Tailwind class reading it under a variant that styles another element
 *   (`before:`, `*:`, `[&_.x]:`);
 * - a JSX element of the declaring module reading it without writing it;
 * - an exported self handle (so every write is in the declaring module).
 *
 * A var written on an element the check cannot name (a `.set()` on a node
 * found at run time) has its stylesheet reads judged for pseudo-elements only.
 */
const selfReads = defineFoldCheck({
  id: "script-var:self-reads",
  // INPUT-KEYED: the verdict is a function of the listed files' bytes and of
  // the listing under plugins/ — both replayed on the next run.
  inputKeyed: true,
  description:
    'A `reach: "self"` script var is read only on the element it is written on — never a pseudo-element, a descendant or a sibling, where var() reads its fallback',
  async context(ctx) {
    const repo = await ctx.repo();
    const declared = await foldRepoFiles(
      repo,
      repo
        .under("plugins")
        .filter((p) => RUNTIME_SOURCE.test(p) && !/\.test\.tsx?$/.test(p)),
      varDeclarationsFold,
      null,
    );
    const self = [...new Set(declared.self)].sort();
    return {
      names: self.filter((n) => !n.endsWith("*")),
      prefixes: self.filter((n) => n.endsWith("*")).map((n) => n.slice(0, -1)),
    };
  },
  files: (repo) =>
    repo
      .under("plugins")
      .filter((p) => READ_SOURCE.test(p) && !/\.test\.tsx?$/.test(p)),
  facts: () => null,
  fold: selfReadsFold,
  verdict(part) {
    const lines = judgeSelfReads(part);
    if (lines.length === 0) return { ok: true };
    return {
      ok: false,
      message: `\`reach: "self"\` script vars read off the element they are written on:\n${lines.join("\n")}`,
      hint:
        "A self var is registered non-inherited: only the element it is written on reads it. Read it in a rule " +
        "whose subject is that element (a class written literally on it), never a ::before / descendant / " +
        'sibling — or declare it `reach: "subtree"` with a `why` naming who below reads it. ' +
        "See plugins/primitives/plugins/css/plugins/script-var.",
    };
  },
});

export default [declarations, selfReads];
