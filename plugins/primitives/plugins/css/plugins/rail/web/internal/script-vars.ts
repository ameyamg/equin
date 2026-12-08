import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/**
 * The rail vars, as a script writes them (a hand-published region, a test
 * fixture's override). Every one is `subtree`: the rail is a contract a region
 * publishes for whatever sits below it — the `rail-<step>` utilities in
 * ui-kit's `app.css` declare the same names and every `rail-follow` /
 * `rail-bleed` descendant reads them inherited.
 */
export const railStartVar = defineScriptVar({
  name: "--rail-start",
  reach: "subtree",
  why: "the region's rail: every descendant rail-follow / rail-bleed (ui-kit app.css) reads it inherited, as it does the rail-<step> utilities' own declaration",
});

export const railEndVar = defineScriptVar({
  name: "--rail-end",
  reach: "subtree",
  why: "the region's rail: every descendant rail-follow / rail-bleed (ui-kit app.css) reads it inherited, as it does the rail-<step> utilities' own declaration",
});

export const railOwedStartVar = defineScriptVar({
  name: "--rail-owed-start",
  reach: "subtree",
  why: "the rail a follower still owes: each descendant rail-follow row (ui-kit app.css) pays it, inherited from the region as the rail-<step> utilities declare it",
});

export const railOwedEndVar = defineScriptVar({
  name: "--rail-owed-end",
  reach: "subtree",
  why: "the rail a follower still owes: each descendant rail-follow row (ui-kit app.css) pays it, inherited from the region as the rail-<step> utilities declare it",
});
