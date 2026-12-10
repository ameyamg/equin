import { defineTheme } from "@plugins/ui/plugins/theme-engine/core";
import { colorPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/color-palette/core";
import { fontFamilyGroup } from "@plugins/ui/plugins/tokens/plugins/font-family/core";
import { typeScaleGroup } from "@plugins/ui/plugins/tokens/plugins/type-scale/core";
import { densityGroup } from "@plugins/ui/plugins/tokens/plugins/density/core";
import { dataViewGroup } from "@plugins/ui/plugins/tokens/plugins/data-view/core";
import { shapeGroup } from "@plugins/ui/plugins/tokens/plugins/shape/core";
import { iconsGroup } from "@plugins/ui/plugins/tokens/plugins/icons/core";
import { shadowGroup } from "@plugins/ui/plugins/tokens/plugins/shadow/core";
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
 * The mockup's menus (`.menu`, `.mm`): outlined in the input hairline
 * (`--line-2`), their text the full foreground (`--text`) — the mock has no
 * tier between text and muted, so the subtle one is the text — and their
 * section headings (`.mm-h`) muted.
 */
const MENUS = {
  popoverBorder: "var(--input)",
  subtleForeground: "var(--foreground)",
  menuLabelForeground: "var(--muted-foreground)",
} as const;

/**
 * The header's glyphs (`.head .ms`: the app's icon) in the muted ink, its
 * title (`.head h1`) in the text colour: the pane header's glyph ink
 * (`toolbarForeground`, which its title would otherwise inherit) and the
 * title's own.
 */
const HEADER_INK = {
  toolbarForeground: "var(--muted-foreground)",
  paneTitleForeground: "var(--foreground)",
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
    ...HEADER_INK,
    ...QUIET_SLIDER,
    ...SEGMENTS,
    ...MENUS,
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
    ...HEADER_INK,
    ...QUIET_SLIDER,
    ...SEGMENTS,
    ...MENUS,
  },
});

/** Inter, as the mockup; its mono (`--mono`: prices, counts, the cost) as
 *  the mockup draws it — its stack names JetBrains Mono, which it never
 *  loads, so it renders the system mono; this app loads JetBrains Mono as a
 *  web font, so the name is left out. Smoothing antialiased (light text on
 *  black). */
const fontFamily = fontFamilyGroup.fragment(
  both({
    fontSans: "'Inter Variable', sans-serif",
    fontMono: "ui-monospace, SFMono-Regular, Menlo, monospace",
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
    // A menu row's words (`.menu button`, `.mm-row`: 12.5px regular on a
    // 1.45 line, 18.125px) — the label role, which keeps its 13px for the
    // source chips (`.src`), within half a pixel of the rows' size.
    fontWeightLabel: "400",
    // A heading in label type (`.col-h .l`, `.costcard .acct`, the thread's
    // head): semibold (`font-label-strong`).
    fontWeightLabelStrong: "600",
    lineHeightLabel: "1.1328125rem",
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
    // The pane edge (`.head`, `.bar`, the collection: 20px a side), and the
    // header row: the mock's `.head` sets its 20px row 12px down, so the
    // header is 44px tall, its row centred.
    documentPadX: "1.25rem",
    chromePaneH: "2.75rem",
    chromePaneRule: "0",
    // `.head`'s gap: the app's icon, then its title 10px after the glyph.
    chromePaneLeadGap: "0.625rem",
    chromePaneTitleRole: "body",
    chromePaneTitleEmphasis: "semibold",
    controlHeightSm: "1.875rem",
    controlPadSm: "0.75rem",
    popoverWidthMenuMax: "20.625rem",
    // A menu row (`.mm-row`): 6px above and below its line, as tall as its
    // words make it (30px floor, under the 30.1px a line gives).
    menuRowPadY: "0.375rem",
    panelRowH: "1.875rem",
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
 *  pills too. A menu (`.menu`) has 10px corners, its rows (`.mm-row`) 6px. */
const shape = shapeGroup.fragment(
  both({
    radiusSegmentTrack: "999px",
    radiusSegment: "999px",
    radiusPopover: "0.625rem",
    radiusPanelRow: "0.375rem",
  }),
);

/** A menu's shadow, the mockup's `--shadow` per scheme (its outline is the
 *  palette's popover border). */
const shadow = shadowGroup.fragment({
  dark: { "shadow-popover": "0 12px 40px rgb(0 0 0 / 0.5)" },
  light: { "shadow-popover": "0 12px 34px rgb(20 20 40 / 0.13)" },
});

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
    // `.search`: a 16px glyph, the text 34px in (10px side, glyph, 8px gap).
    searchIconSize: "1rem",
    searchTextStart: "2.125rem",
    // `.bar`: 10px between its items, right under the header (the header's
    // own row already sits 12px down) and 10px above the collection; its
    // tools (`.tool`) 18px glyphs in the muted ink.
    toolbarPadTop: "0px",
    toolbarPadBottom: "0.625rem",
    toolbarGap: "0.625rem",
    toolbarSpaceBelow: "0.625rem",
    toolbarControlIcon: "1.125rem",
    toolbarControlInk: "var(--muted-foreground)",
    // A day heading (`.grp-h`): on the pane edge, its label 13px medium in
    // the text ink, its count 11px mono faint; 18px above a later day, 10px
    // over its pictures (`galleryBodyPadY`, less the heading's shorter line).
    groupHeaderPadX: "0px",
    groupHeaderPadY: "0px",
    groupLabelRole: "label",
    groupLabelEmphasis: "medium",
    groupLabelInk: "var(--foreground)",
    groupCountRole: "2xs",
    groupCountEmphasis: "normal",
    groupCountFamily: "mono",
    groupGap: "1rem",
    galleryBodyPadY: "0.6875rem",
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
    shadow,
    icons,
    dataView,
  ],
});
