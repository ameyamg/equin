import {
  DEFAULT_THEME_ID,
  defineTheme,
} from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "../../core";

// The look every scope starts on, and what a scope whose selected theme no
// longer exists falls back to. Every group paints its schema defaults except
// the dark accent text, which this theme declares: the floor-derived value
// (`primaryText` lifted off `--primary` to 4.5:1 on the dark card) reads but
// is dim, and Default's links stay at the brighter 6.8:1 the user picked (D21).
// Contributed here rather than by theme-engine, so the fragment is typed by
// the group it names.
export const defaultTheme = defineTheme({
  id: DEFAULT_THEME_ID,
  label: "Default",
  fragments: [
    colorPaletteGroup.fragment({
      light: {},
      dark: { primaryText: "oklch(0.7 0.11 240)" },
    }),
  ],
});
