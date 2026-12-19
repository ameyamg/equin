import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";

/**
 * Dark only: the redesign prototype (proto-1793181461-uvir4e) is dark and its
 * theme has no light palette, so the app declares the one scheme it draws.
 */
export const deployApp = defineApp({
  id: "deploy",
  name: "Deploy",
  basePath: "/deploy",
  icon: symbol("cloud"),
  category: ["Publishing"],
  colorMode: { only: "dark" },
});
