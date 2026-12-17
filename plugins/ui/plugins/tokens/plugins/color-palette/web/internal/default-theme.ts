import {
  DEFAULT_THEME_ID,
  defineTheme,
} from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup, DEFAULT_DARK_PRIMARY_TEXT } from "../../core";

// The look every scope starts on, and what a scope whose selected theme no
// longer exists falls back to. Every group paints its schema defaults except
// the dark accent text, which this theme declares (`DEFAULT_DARK_PRIMARY_TEXT`:
// brighter than the floor-derived value, the user's pick, D21).
// Contributed here rather than by theme-engine, so the fragment is typed by
// the group it names.
export const defaultTheme = defineTheme({
  id: DEFAULT_THEME_ID,
  label: "Default",
  fragments: [
    colorPaletteGroup.fragment({
      light: {},
      dark: { primaryText: DEFAULT_DARK_PRIMARY_TEXT },
    }),
  ],
});
