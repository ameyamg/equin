import { both, defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { fontFamilyGroup } from "@plugins/ui/plugins/tokens/plugins/font-family/core";
import { surfacePartsGroup } from "@plugins/ui/plugins/tokens/plugins/surface-parts/core";

/*
 * The Flashcards look: the approved prototype (proto-1796941087-qzib19). Each
 * constant is the mockup's custom property of the same name — `:root` for the
 * light side, `:root[data-theme="dark"]` for the dark one. The app is dark by
 * default (`colorMode: "dark"` in its `defineApp`); the light side is kept for
 * a user who switches the app to light.
 */

/** The mockup's default `--accent` (persimmon), the same in both schemes. */
const ACCENT = "#e4572e";

const LIGHT = {
  bg: "#f4f1ea", // --bg
  surface: "#fffdf8", // --surface
  sunk: "#ece8de", // --sunk
  ink: "#1c1a17", // --ink
  muted: "#6f6a60", // --muted
  line: "#e2dccf", // --line
  good: "#1f8a5b", // --good
  bad: "#c8372d", // --bad
  far: "#5b6ee1", // --far
};

const DARK = {
  bg: "#131210", // --bg
  surface: "#1d1b17", // --surface
  sunk: "#25231e", // --sunk
  ink: "#f1ede3", // --ink
  muted: "#a39d8f", // --muted
  line: "#34312a", // --line
  good: "#4cc38a", // --good
  bad: "#f0685c", // --bad
  far: "#8f9dff", // --far
};

/**
 * Surfaces and text, per scheme. `primary` is the mockup's filled button
 * (`.btn.primary`: the accent, white text); `accent` is the palette's hover
 * tone, the mockup's `--sunk` (`.icon-btn:hover`). `success` is
 * `--good` (a right answer), `destructive` `--bad` (a miss), `info` `--far`
 * (the "not soon" answer). `--fill` (#3fa58a, a known card's share of a
 * bar) is set where the bars are drawn (home), not here.
 */
function palette(c: typeof LIGHT) {
  return {
    background: c.bg,
    foreground: c.ink,
    card: c.surface,
    cardForeground: c.ink,
    popover: c.surface,
    popoverForeground: c.ink,
    primary: ACCENT,
    primaryForeground: "#ffffff",
    primaryText: ACCENT,
    secondary: c.sunk,
    secondaryForeground: c.ink,
    muted: c.sunk,
    mutedForeground: c.muted,
    faintForeground: c.muted,
    accent: c.sunk,
    accentForeground: c.ink,
    destructive: c.bad,
    destructiveForeground: "#ffffff",
    success: c.good,
    successForeground: "#ffffff",
    info: c.far,
    infoForeground: "#ffffff",
    border: c.line,
    input: c.line,
    ring: c.muted,
  };
}

const colorPalette = colorPaletteGroup.fragment({
  light: palette(LIGHT),
  dark: palette(DARK),
});

/**
 * The mockup's text is the system UI face (`body`), its display face — deck
 * names, a card's English side, the finish title — Fraunces (`--display`),
 * which the Google Fonts loader serves from its catalog. Its italic (a
 * card's latin word, `.f-word`) is the browser's slanted roman in the mockup
 * too: the mockup's sheet loads no italic either. Antialiased, as the
 * mockup's `body`.
 */
const fontFamily = fontFamilyGroup.fragment(
  both({
    fontSans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    fontSerif: 'Fraunces, Georgia, "Times New Roman", serif',
    fontSmoothing: "antialiased",
  }),
);

/**
 * The home column (`.home`): at most 620px wide with its 20px insets
 * (border-box), 64px under.
 */
const surfaceParts = surfacePartsGroup.fragment(
  both({
    partPageMaxW: "38.75rem",
    partPagePadX: "1.25rem",
    partPagePadBottom: "4rem",
  }),
);

/**
 * The Flashcards app's own theme. Selected for the app in
 * `config/ui/theme-engine/@app/flashcards/theme.jsonc`. A group it does not
 * mention paints that group's schema defaults.
 */
export const flashcardsTheme = defineTheme({
  id: "flashcards",
  label: "Flashcards",
  fragments: [colorPalette, fontFamily, surfaceParts],
});
