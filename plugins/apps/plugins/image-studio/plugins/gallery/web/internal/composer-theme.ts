import { both, defineSubTheme } from "@plugins/ui/plugins/theme-engine/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { shapeGroup } from "@plugins/ui/plugins/tokens/plugins/shape/core";
import { materialGroup } from "@plugins/ui/plugins/tokens/plugins/material/core";
import { shadowGroup } from "@plugins/ui/plugins/tokens/plugins/shadow/core";

/**
 * The prompt bar's controls (`.ctrls`): the mockup's `.pill` — 28px tall,
 * 8px sides, a 5px glyph gap, 8px corners (the `sm` control, which the rest
 * of the app draws 30px for the toolbar) — and its cost button (`.costbtn`:
 * 26px, 6px sides, 6px corners, the `xs` control). Only the prompt bar wears
 * it (a sub-theme over the app's), so the toolbar keeps its 30px controls and
 * the menus opened from the bar leave it.
 *
 * The bar itself is floating chrome (`SURFACE_LEVELS.float`) in the mockup's
 * glass (`.composer`): `--glass` under a 20px, 1.4× saturated blur, the input
 * hairline (`--line-2`), 18px corners and `--shadow`, per scheme.
 */
export const studioComposerTheme = defineSubTheme({
  id: "image-studio-composer",
  label: "Image Studio prompt bar",
  fragments: [
    densityGroup.fragment(
      both({
        controlHeightSm: "1.75rem",
        // 8px from the pill's edge to its glyph: the button's 1px border
        // (transparent) plus 7px.
        controlPadSm: "0.4375rem",
        controlGapSm: "0.3125rem",
        controlHeightXs: "1.625rem",
        controlPadXs: "0.375rem",
        // Generate (`.go`, the bar's one `md` control): a 19px arrow.
        controlIconMd: "1.1875rem",
      }),
    ),
    shapeGroup.fragment(
      both({
        radiusControlSm: "0.5rem",
        radiusControlXs: "0.375rem",
        radiusFloat: "1.125rem",
      }),
    ),
    materialGroup.fragment({
      dark: {
        floatFill: "rgb(22 22 26 / 0.8)",
        floatBackdrop: "blur(20px) saturate(1.4)",
        floatBorder: "var(--input)",
      },
      light: {
        floatFill: "rgb(255 255 255 / 0.84)",
        floatBackdrop: "blur(20px) saturate(1.4)",
        floatBorder: "var(--input)",
      },
    }),
    shadowGroup.fragment({
      dark: { "shadow-float": "0 12px 40px rgb(0 0 0 / 0.5)" },
      light: { "shadow-float": "0 12px 34px rgb(20 20 40 / 0.13)" },
    }),
  ],
});
