import { defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { fontFamilyGroup } from "@plugins/ui/plugins/tokens/plugins/font-family/core";
import { both } from "@plugins/ui/plugins/theme-engine/core";

// The mockup's palette (proto-1794402256-h6epb3): near-black surfaces in the
// dark scheme, near-white in the light one, and one amber accent.
const AMBER = "#e0a172";
const ON_AMBER = "#1a1208";

/**
 * Surfaces, text and the amber accent, per scheme. `primary` is the accent
 * fill of the mockup's Generate button, Iterate and the active view chip.
 */
const colorPalette = colorPaletteGroup.fragment({
  dark: {
    background: "#0b0b0d",
    foreground: "#ececef",
    card: "#131316",
    cardForeground: "#ececef",
    popover: "#131316",
    popoverForeground: "#ececef",
    primary: AMBER,
    primaryForeground: ON_AMBER,
    secondary: "#1b1b1f",
    secondaryForeground: "#ececef",
    muted: "#1b1b1f",
    mutedForeground: "#a0a0aa",
    faintForeground: "#6c6c76",
    accent: "#1b1b1f",
    accentForeground: "#ececef",
    border: "#232328",
    input: "#2e2e35",
    ring: AMBER,
  },
  light: {
    background: "#f7f7f8",
    foreground: "#18181b",
    card: "#ffffff",
    cardForeground: "#18181b",
    popover: "#ffffff",
    popoverForeground: "#18181b",
    primary: AMBER,
    primaryForeground: ON_AMBER,
    secondary: "#efeff2",
    secondaryForeground: "#18181b",
    muted: "#efeff2",
    mutedForeground: "#5d5d68",
    faintForeground: "#94949e",
    accent: "#efeff2",
    accentForeground: "#18181b",
    border: "#e5e5ea",
    input: "#d8d8de",
    ring: AMBER,
  },
});

/** Inter, as the mockup; smoothing antialiased (light text on black). */
const fontFamily = fontFamilyGroup.fragment(
  both({
    fontSans: "'Inter Variable', sans-serif",
    fontSmoothing: "antialiased",
  }),
);

/**
 * The Image Studio's own theme, selected for the app in
 * `config/ui/theme-engine/@app/image-studio/theme.jsonc`. A group it does not
 * mention paints its schema defaults.
 */
export const imageStudioTheme = defineTheme({
  id: "image-studio",
  label: "Image Studio",
  fragments: [colorPalette, fontFamily],
});
