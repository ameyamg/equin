import { both, defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { fontFamilyGroup } from "@plugins/ui/plugins/tokens/plugins/font-family/core";
import { shadowGroup } from "@plugins/ui/plugins/tokens/plugins/shadow/core";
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
  fill: "#3fa58a", // --fill
  shadow: "0 1px 2px rgba(40,30,10,.05), 0 8px 28px rgba(40,30,10,.07)", // --shadow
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
  fill: "#3fa58a", // --fill
  shadow: "0 1px 2px rgba(0,0,0,.3), 0 10px 30px rgba(0,0,0,.35)", // --shadow
};

/**
 * Surfaces and text, per scheme. `primary` is the mockup's filled button
 * (`.btn.primary`: the accent, white text); `accent` is the palette's hover
 * tone, the mockup's `--sunk` (`.icon-btn:hover`). `success` is
 * `--good` (a right answer), `destructive` `--bad` (a miss), `info` `--far`
 * (the "not soon" answer). `meterFill` is `--fill` (a known card's share
 * of a bar) on a `--sunk` track (`meterTrack`).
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
    meterFill: c.fill,
    meterTrack: c.sunk,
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
    fontOpticalAxis: "variable",
  }),
);

/**
 * The home column (`.home`): at most 620px wide with its 20px insets
 * (border-box), 64px under.
 */
const surfaceParts = surfacePartsGroup.fragment(
  both({
    // The decks start where the mock's do, under its 74px brand row (`.top`:
    // 22 + a 26px line + 26): that row less the 40px pane header and the
    // 8px the deck list stands below the page's top edge (measured by the
    // compare: the decks landed at 82px with the header alone subtracted).
    partPagePadTop: "calc(4.63rem - var(--chrome-pane-h) - 0.5rem)",
    partPageMaxW: "38.75rem",
    partPagePadX: "1.25rem",
    partPagePadBottom: "4rem",
  }),
);

/**
 * The brand row (`.top .brand`) is the pane header: its title at the mock's
 * 18px semibold (the heading rung), with no rule under it. The mock draws the
 * name in Fraunces at the column's edge; the header keeps the system face and
 * the pane edge (no serif pick for a pane title, and a header stands on the
 * pane edge in every app).
 */
const density = densityGroup.fragment(
  both({
    chromePaneTitleRole: "heading",
    chromePaneTitleEmphasis: "semibold",
    chromePaneRule: "0px",
  }),
);

/** A raised surface (a deck, a card) wears the mockup's `--shadow`. */
const shadow = shadowGroup.fragment({
  light: { "shadow-lg": LIGHT.shadow },
  dark: { "shadow-lg": DARK.shadow },
});

/**
 * The Flashcards app's own theme. Selected for the app in
 * `config/ui/theme-engine/@app/flashcards/theme.jsonc`. A group it does not
 * mention paints that group's schema defaults.
 */
export const flashcardsTheme = defineTheme({
  id: "flashcards",
  label: "Flashcards",
  fragments: [colorPalette, density, fontFamily, shadow, surfaceParts],
});
