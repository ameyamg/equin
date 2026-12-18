/** The ring's stroke: `hairline` 0.5px (a frame's edge over a picture),
 *  `thin` 1px (a drop target, a cover's hairline), `medium` 1.5px, `regular`
 *  2px (the weight of `state-ring` and the focus ring). */
export type RingWeight = "hairline" | "thin" | "medium" | "regular";

/** Each weight's width, in CSS. */
export const RING_WIDTH: Record<RingWeight, string> = {
  hairline: "0.5px",
  thin: "1px",
  medium: "1.5px",
  regular: "2px",
};

/**
 * The over-content ring in plain CSS, for a stylesheet no React component
 * reaches (a picture drawn in a shadow root from a CSS string): the same
 * layer a `<Ringed>` ring is — full-bleed inside the host, over its children, on its
 * corners, click-through — as the host's `::after`. Its colour is the host's
 * `--ring-over` custom property, so a state (`:hover`) changes the colour by
 * setting the property, never by writing a second ring:
 *
 *   ${overContentRingCss([".card"], "thin")}
 *   .card{--ring-over:var(--line)} .card:hover{--ring-over:rgba(0,0,0,.2)}
 *
 * It positions the hosts too (`position: relative`, at zero specificity —
 * `:where(…)` — so a host's own `absolute` / `sticky` still wins and still
 * contains the ring): there is no ring without the box it rings. Each host
 * is one selector (a list, so a selector holding a comma — `:is(.a,.b)` —
 * stays whole). The host must not use its own `::after`.
 */
export function overContentRingCss(
  hosts: readonly string[],
  weight: RingWeight,
): string {
  const selector = hosts.map((s) => `${s}::after`).join(",");
  const positioned = `:where(${hosts.join(",")}){position:relative}`;
  return `${positioned}${selector}{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 0 ${RING_WIDTH[weight]} var(--ring-over,transparent);transition:box-shadow .18s}`;
}
