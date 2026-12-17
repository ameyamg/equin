import { defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import {
  colorPaletteGroup,
  DEFAULT_DARK_PRIMARY_TEXT,
} from "@plugins/ui/plugins/tokens/plugins/color-palette/core";

/**
 * The Places app's own theme: the Default look (the schema defaults, and
 * Default's bright dark links), so Places never wears the desktop's runtime
 * theme choice. Selected for the app in
 * `config/ui/theme-engine/@app/places/theme.jsonc`. Light only — but that is
 * the app's declared `colorMode` (`core/app.ts`), which stamps the light scheme
 * on its scope for every token group, not something a theme spells group by
 * group.
 */
export const placesTheme = defineTheme({
  id: "places",
  label: "Places",
  fragments: [
    colorPaletteGroup.fragment({
      light: {},
      dark: { primaryText: DEFAULT_DARK_PRIMARY_TEXT },
    }),
  ],
});
