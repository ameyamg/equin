import { both, defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { fontFamilyGroup } from "@plugins/ui/plugins/tokens/plugins/font-family/core";
import { iconsGroup } from "@plugins/ui/plugins/tokens/plugins/icons/core";
import { shadowGroup } from "@plugins/ui/plugins/tokens/plugins/shadow/core";
import { surfacePartsGroup } from "@plugins/ui/plugins/tokens/plugins/surface-parts/core";
import { typeScaleGroup } from "@plugins/ui/plugins/tokens/plugins/type-scale/core";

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
  meh: "#b7791f", // --meh
  fill: "#3fa58a", // --fill
  shadow: "0 1px 2px rgba(40,30,10,.05), 0 8px 28px rgba(40,30,10,.07)", // --shadow
  // The accent as TEXT: the persimmon darkened to the least lightness that
  // reads 4.5:1 on the page (the mockup's #e4572e is 3.27:1 there).
  accentText: "oklch(0.557 0.184 36.5)",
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
  meh: "#e9b949", // --meh
  fill: "#3fa58a", // --fill
  shadow: "0 1px 2px rgba(0,0,0,.3), 0 10px 30px rgba(0,0,0,.35)", // --shadow
  accentText: ACCENT, // reads on the dark page as the mockup draws it
};

/**
 * Surfaces and text, per scheme. `primary` is the mockup's filled button
 * (`.btn.primary`: the accent, white text); `accent` is the palette's hover
 * tone, the mockup's `--sunk` (`.icon-btn:hover`). `success` is
 * `--good` (a right answer), `destructive` `--bad` (a miss), `warning` `--meh`
 * (a shaky answer), `info` `--far` (the "not soon" answer). `meterFill` is `--fill` (a known card's share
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
    primaryText: c.accentText,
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
    warning: c.meh,
    warningForeground: "#1c1a17",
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
 * The mockup's `body` line (`line-height: 1.45`): the line every element
 * inherits when no role sets its own, so a Flashcards rule sizing plain text
 * gets the mock's line without restating it. A role (a `Button`'s control
 * words, a `ToggleChip`'s tag) keeps its own line height.
 */
const typeScale = typeScaleGroup.fragment(both({ lineHeightBase: "1.45" }));

/**
 * The home column (`.home`): at most 620px wide with its 20px insets
 * (border-box), 64px under.
 */
const surfaceParts = surfacePartsGroup.fragment(
  both({
    // The decks start where the mock's do, 74px down (its 40px header row,
    // `.top`, then the column's 34px top inset): that less the pane header.
    partPagePadTop: "calc(4.63rem - var(--chrome-pane-h))",
    partPageMaxW: "38.75rem",
    partPagePadX: "1.25rem",
    partPagePadBottom: "4rem",
  }),
);

/**
 * The brand row (`.top`) is the standard pane header, top left on the pane
 * edge like every app's (the user's pick over a brand row on the page
 * column): its title at the mock's 18px semibold (the heading rung), with no
 * rule under it.
 */
const density = densityGroup.fragment(
  both({
    chromePaneTitleRole: "heading",
    chromePaneTitleEmphasis: "semibold",
    chromePaneRule: "0px",
    // The decks are one ungrouped DataView section: no band above its rows
    // (the mock's list starts at the column's top inset).
    sectionBodyPadTop: "0px",
  }),
);

/** A raised surface (a deck, a card) wears the mockup's `--shadow`. */
const shadow = shadowGroup.fragment({
  light: { "shadow-lg": LIGHT.shadow },
  dark: { "shadow-lg": DARK.shadow },
});

/**
 * Line icons as the mockup draws them (2.2 stroke, round caps): the app's own
 * family (`flashcardsIcons`, flashcards/icons), which falls back to each
 * symbol's Lucide counterpart for the names it does not draw.
 */
const icons = iconsGroup.fragment(both({ iconFamily: "flashcards" }));

/**
 * The Flashcards app's own theme. Selected for the app in
 * `config/ui/theme-engine/@app/flashcards/theme.jsonc`. A group it does not
 * mention paints that group's schema defaults.
 */
export const flashcardsTheme = defineTheme({
  id: "flashcards",
  label: "Flashcards",
  fragments: [
    colorPalette,
    density,
    fontFamily,
    icons,
    shadow,
    surfaceParts,
    typeScale,
  ],
});
