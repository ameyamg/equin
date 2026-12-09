import { defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { fontFamilyGroup } from "@plugins/ui/plugins/tokens/plugins/font-family/core";
import { typeScaleGroup } from "@plugins/ui/plugins/tokens/plugins/type-scale/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { dataViewGroup } from "@plugins/ui/plugins/tokens/plugins/data-view/core";
import { shapeGroup } from "@plugins/ui/plugins/tokens/plugins/shape/core";
import { iconsGroup } from "@plugins/ui/plugins/tokens/plugins/icons/core";
import { both } from "@plugins/ui/plugins/theme-engine/core";

// The mockup's palette (proto-1794402256-h6epb3): near-black surfaces in the
// dark scheme, near-white in the light one, and one amber accent.
const AMBER = "#e0a172";
const ON_AMBER = "#1a1208";

/**
 * The thumbnail-size slider, lighter than the mockup's accent range (the
 * user's call): a faint fill and a grey knob, so the toolbar's one accent
 * stays the active view chip.
 */
const QUIET_SLIDER = {
  sliderTrackFill: "var(--faint-foreground)",
  sliderKnob: "var(--muted-foreground)",
} as const;

/**
 * The view toolbar's Grid / Feed switch as the mockup's `.modes`: an outlined
 * track (`--line-2`, no fill), the pick on the raised fill (`--raise`) in a
 * hairline ring.
 */
const SEGMENTS = {
  segmentTrackFill: "transparent",
  segmentTrackBorder: "var(--input)",
  segmentOnFill: "var(--muted)",
  segmentOnRing: "var(--input)",
} as const;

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
    ...QUIET_SLIDER,
    ...SEGMENTS,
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
    ...QUIET_SLIDER,
    ...SEGMENTS,
  },
});

/** Inter, as the mockup; its mono stack (`--mono`: prices, counts, the
 *  cost); smoothing antialiased (light text on black). */
const fontFamily = fontFamilyGroup.fragment(
  both({
    fontSans: "'Inter Variable', sans-serif",
    fontMono:
      'ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, monospace',
    fontSmoothing: "antialiased",
  }),
);

/**
 * The mockup's controls (`.pill`, `.tool`, `.mm-row`): 12px regular labels —
 * the `control` role; a primary action (`.btn`, Iterate) at 500, its strong
 * weight.
 */
const typeScale = typeScaleGroup.fragment(
  both({
    fontSizeControl: "0.75rem",
    lineHeightControl: "1rem",
    fontWeightControl: "400",
    fontWeightControlStrong: "500",
    // The mockup sets every line at 1.45 (`body`): the body rung's 14px
    // (the pane title, the prompt) on a 20.3px line.
    lineHeightBody: "1.26875rem",
  }),
);

/**
 * The mockup's metrics: the header (`.head`) draws no rule under it and its
 * title (`.head h1`) is 14px semibold — the body rung, semibold; the
 * toolbar's items (`.src`, `.tool`, `.search`, `.modes`) are 30px tall, a
 * labelled one 12px a side; the
 * model menu (`.mm`) is 330px wide with its prices and makers — the menu
 * width (the model menu takes it whole, other menus cap there).
 */
const density = densityGroup.fragment(
  both({
    chromePaneRule: "0",
    chromePaneTitleRole: "body",
    chromePaneTitleEmphasis: "semibold",
    controlHeightSm: "1.875rem",
    controlPadSm: "0.75rem",
    popoverWidthMenuMax: "20.625rem",
    // The quiet slider (QUIET_SLIDER): a 2px track, a 9px knob.
    sliderTrackH: "0.125rem",
    sliderKnobSize: "0.5625rem",
    // The Grid / Feed track (`.modes button`): 26px segments, 30px wide
    // around a 16px glyph.
    segmentHeight: "1.625rem",
    segmentPadX: "0.4375rem",
  }),
);

/** The Grid / Feed track as the mockup's `.modes`: a pill, its segments
 *  pills too. */
const shape = shapeGroup.fragment(
  both({
    radiusSegmentTrack: "999px",
    radiusSegment: "999px",
  }),
);

/** The mockup's glyphs are Material Symbols Rounded (`.ms`). */
const icons = iconsGroup.fragment(both({ iconShape: "rounded" }));

/**
 * The gallery's toolbar as the mockup's `.bar`: the sources (`.src`) are
 * outlined 30px pills in the 13px body type — the input hairline, muted ink,
 * 12px sides — the active one filled with the accent in its dark ink, and
 * each count (`.n`) 11px mono at 70% of its chip's ink; no glyph on a chip,
 * the `+` (`.src.add`) a dashed ring of the same hairline around a muted
 * glyph — shown while the views lane is hovered (the user's call; the
 * DataView default). The search (`.search`) is the raise well, 200px wide,
 * 8px corners, no `/` hint.
 */
const dataView = dataViewGroup.fragment(
  both({
    viewChipRole: "label",
    viewChipEmphasis: "normal",
    viewChipActiveEmphasis: "medium",
    viewChipCountRole: "2xs",
    viewChipCountEmphasis: "normal",
    viewChipCountFamily: "mono",
    viewChipCountInk: "color-mix(in oklab, currentColor 70%, transparent)",
    viewChipIcon: "never",
    viewChipRadius: "1rem",
    viewChipGap: "0.375rem",
    viewChipSpacing: "0.375rem",
    viewSwitcherGap: "0.375rem",
    viewChipActiveFill: "var(--primary)",
    viewChipActiveInk: "var(--primary-foreground)",
    viewChipActiveRing: "var(--primary)",
    viewChipRing: "var(--input)",
    viewAddRadius: "1rem",
    viewAddRing: "var(--input)",
    viewAddRingStyle: "dashed",
    viewAddInk: "var(--muted-foreground)",
    searchShortcutHint: "hide",
    searchWidth: "12.5rem",
    searchRadius: "0.5rem",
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
  fragments: [
    colorPalette,
    fontFamily,
    typeScale,
    density,
    shape,
    icons,
    dataView,
  ],
});
