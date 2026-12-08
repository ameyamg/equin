import { defineFoldCheck } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import { varDeclarationsFold } from "./declarations.scan";

/**
 * Every script-written CSS custom property is declared once, readably:
 * `defineScriptVar({ name: "--x", reach })` (primitives/css/script-var) with
 * a literal name and reach, and a literal `why` on a `subtree` var.
 *
 * One declaration per name, because the reach is a property of the NAME in
 * the page: a `self` var is registered non-inherited for the whole document,
 * so a second declaration of it as `subtree` would silently stop reaching
 * its readers. Literal, because this check reads them from the source.
 */

/** A runtime folder's script, where vars are declared (not check/, lint/, e2e/). */
const RUNTIME_SOURCE = /\/(web|core|shared|exhibits)\/.*\.tsx?$/;

const check = defineFoldCheck({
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
      .filter((p) => RUNTIME_SOURCE.test(p) && !/\.test\.tsx?$/.test(p)),
  facts: () => null,
  fold: varDeclarationsFold,
  verdict({ declared, unreadable }) {
    const twice = Object.entries(declared)
      .filter(([, ats]) => ats.length > 1)
      .map(([name, ats]) => `  ${name}: ${ats.join(", ")}`);
    const lines = [...unreadable, ...twice];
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

export default check;
