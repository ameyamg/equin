import { both, defineSubTheme } from "@plugins/ui/plugins/theme-engine/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { shapeGroup } from "@plugins/ui/plugins/tokens/plugins/shape/core";

/**
 * The prompt bar's controls (`.ctrls`): the mockup's `.pill` — 28px tall,
 * 8px sides, a 5px glyph gap, 8px corners (the `sm` control, which the rest
 * of the app draws 30px for the toolbar) — and its cost button (`.costbtn`:
 * 26px, 6px sides, 6px corners, the `xs` control). Only the prompt bar wears
 * it (a sub-theme over the app's), so the toolbar keeps its 30px controls and
 * the menus opened from the bar leave it.
 */
export const studioComposerTheme = defineSubTheme({
  id: "image-studio-composer",
  label: "Image Studio prompt bar",
  fragments: [
    densityGroup.fragment(
      both({
        controlHeightSm: "1.75rem",
        controlPadSm: "0.5rem",
        controlGapSm: "0.3125rem",
        controlHeightXs: "1.625rem",
        controlPadXs: "0.375rem",
      }),
    ),
    shapeGroup.fragment(
      both({
        radiusControlSm: "0.5rem",
        radiusControlXs: "0.375rem",
      }),
    ),
  ],
});
