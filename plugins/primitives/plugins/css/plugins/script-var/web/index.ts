import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { defineScriptVar, defineScriptVarFamily } from "./internal/script-var";
export type {
  CssVarName,
  ScriptVar,
  ScriptVarDeclaration,
  ScriptVarFamily,
  ScriptVarReach,
  ScriptVarValue,
} from "./internal/script-var";

export default {
  description:
    'Script-written CSS custom properties, declared with their reach: defineScriptVar({ name, reach: "self" }) registers the var non-inherited (CSS.registerProperty, syntax *, so var() fallbacks read as before) and a write restyles only its element; reach "subtree" keeps it inherited — descendants read it — with a written why. The handle sets, clears, reads and spreads it into a JSX style (style(value)); defineScriptVarFamily names a family by prefix. The only spelling of a script write of a custom property (css-var-safety/no-raw-css-var-write); script-var:declarations keeps one literal declaration per name.',
  contributions: [],
} satisfies PluginDefinition;
