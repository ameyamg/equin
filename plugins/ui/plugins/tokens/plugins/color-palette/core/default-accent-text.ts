/**
 * The Default theme's dark accent text (`primaryText`): 6.8:1 on the dark
 * card. The floor-derived value (`var(--primary)` lifted to 4.5:1) reads but
 * is dim, and Default's links stay at this brighter value — the user's pick
 * (D21). Not the schema's `darkDefault`: a theme with its own `primary` would
 * then draw its links in Default's blue. A theme that keeps Default's accent
 * fill and wants Default's links sets it in its dark fragment, so every one
 * shares this value rather than copying the literal.
 */
export const DEFAULT_DARK_PRIMARY_TEXT = "oklch(0.7 0.11 240)";
