import { both, defineSubTheme } from "@plugins/ui/plugins/theme-engine/core";
import { subThemeScope } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { dataViewGroup } from "@plugins/ui/plugins/tokens/plugins/data-view/core";

/**
 * A worked example of a mock's dense media row, as theme values: a 72px 16/9
 * cover thumbnail, 5px × 8px row padding and a 14px gap between the
 * thumbnail, the text and the trailing slots. An app theme sets the same keys
 * in its own `densityGroup` / `dataViewGroup` fragments (or a sub-theme around
 * the one dense list). With the list's `stackedTrailing: "slots"` the row is
 * 40.5 + 2 × 5 = 50.5px. Worn by the `data-view/list-dense-media` exhibit,
 * which `e2e/list-dense-media.ts` measures.
 */
export const denseMediaRowExampleTheme = defineSubTheme({
  id: "data-view-dense-media-row-example",
  label: "DataView dense media row (example)",
  fragments: [
    densityGroup.fragment(
      both({
        coverThumbW: "4.5rem",
        coverThumbH: "2.53125rem",
        padRowY: "0.3125rem",
        padRowX: "0.5rem",
        rowGap: "0.875rem",
      }),
    ),
    dataViewGroup.fragment(both({ listSlotGap: "0.875rem" })),
  ],
});

export const denseMediaRowExampleScope = subThemeScope(
  denseMediaRowExampleTheme,
);
