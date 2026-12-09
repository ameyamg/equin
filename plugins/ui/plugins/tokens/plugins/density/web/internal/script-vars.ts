import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/**
 * This group's tokens a region re-states from script (a style object on a
 * box): declared here, once, so every region overriding one shares its
 * declaration. Theme tokens are declared on the root and inherited, so an
 * override reaches every control or row below it.
 */
export const controlHeightSmVar = defineScriptVar({
  name: "--control-height-sm",
  reach: "subtree",
  why: "a density token: every sm control below the override (control-sm utilities, app.css) reads it inherited",
});

export const controlIconSmVar = defineScriptVar({
  name: "--control-icon-sm",
  reach: "subtree",
  why: "a density token: every sm control's glyph below the override (size-control-icon-sm, app.css) reads it inherited",
});

export const controlHeightLgVar = defineScriptVar({
  name: "--control-height-lg",
  reach: "subtree",
  why: "a density token: every lg control below the override reads it inherited",
});

export const treeIndentVar = defineScriptVar({
  name: "--tree-indent",
  reach: "subtree",
  why: "a density token: every tree row below the override reads it inherited for its indent",
});
