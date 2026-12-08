/** The lint rule: feature code states no inset. */
export const LINT_RULE = "surface-parts/no-spacing-in-feature";
/** Its stylesheet half, a check. */
export const CSS_RULE = "surface-parts:no-spacing-in-feature-css";
/** The lint rule that keeps the rail private: feature code writes no `rail-*` class. */
export const RAIL_RULE = "rail/no-rail-in-feature";
/** The check that holds the count of rail tokens in source (css/rail). */
export const RAIL_COUNT_RULE = "rail:tokens-only-shrink";
/** The rules whose exemptions may only shrink. */
export const RATCHETED_RULES: ReadonlySet<string> = new Set([
  LINT_RULE,
  CSS_RULE,
  RAIL_RULE,
  RAIL_COUNT_RULE,
]);
