import type { OverRing } from "@plugins/primitives/plugins/css/plugins/ring/web";

/**
 * The ring of an accepting drop target that is a box AROUND other content (a
 * wrapper round a row, a section's rows, a section header): the over-content
 * ring, drawn by that box as a `<Ringed ring={over ? DROP_RING : null}>`.
 *
 * A target that is its own box (a tree row, a scroller) takes
 * `DROP_TARGET_RING` instead — in the same colour.
 */
export const DROP_RING: OverRing = {
  weight: "thin",
  colour: "ring-primary/40",
};
