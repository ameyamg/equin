/** The lint rule: feature code states no inset. */
export const LINT_RULE = "surface-parts/no-spacing-in-feature";
/** Its stylesheet half, a check. */
export const CSS_RULE = "surface-parts:no-spacing-in-feature-css";
/**
 * The hand-built shapes a shared part draws (`primitives/css`'s
 * `css:no-hand-built-shape`, one id per shape, and its class-name half for
 * the hover reveal): the apps that hand-build one today carry debt that only
 * shrinks, like their spacing.
 */
export const SHAPE_RULES: readonly string[] = [
  "css:no-hand-built-shape:grid",
  "css:no-hand-built-shape:sideways-scroll",
  "css:no-hand-built-shape:hover-reveal",
  "hover-reveal-safety/no-hand-hover-reveal",
];
/** The rules whose exemptions may only shrink. */
export const RATCHETED_RULES: ReadonlySet<string> = new Set([
  LINT_RULE,
  CSS_RULE,
  ...SHAPE_RULES,
]);
