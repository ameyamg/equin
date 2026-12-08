import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/**
 * A kit piece's entrance delay. A card's markup also sets it inline in its
 * HTML (`style="--k-delay:…"`); script sets it on a piece about to enter.
 */
export const kitDelayVar = defineScriptVar({
  name: "--k-delay",
  reach: "subtree",
  why: "the .k-in / .k-cover / .k-grow parts inside a .k-enter piece start their entrance after it (kit.css)",
});
