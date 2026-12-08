import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/**
 * The app rail's width as a CSS var (`APP_RAIL_WIDTH`, or `0px` without a
 * rail), set by every rail framing (`app-rail-framing/rail`, `/hidden`, and
 * the layout's railless fallback) on the row holding the rail and the body.
 */
export const appRailWidthVar = defineScriptVar({
  name: "--app-rail-width",
  reach: "subtree",
  why: "AppRail, a child of the framing row, sizes itself from it (w-(--app-rail-width))",
});
