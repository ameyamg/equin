import type { ReactNode } from "react";
import { Ring } from "@plugins/primitives/plugins/css/plugins/ring/web";

/**
 * The ring of an accepting drop target that is a box AROUND other content (a
 * wrapper round a row, a section's rows, a section header): the over-content
 * `<Ring>`, the last child of that `relative` box.
 *
 * A target that is its own box (a tree row, a scroller) takes
 * `DROP_TARGET_RING` instead — in the same colour.
 */
export function DropRing(): ReactNode {
  return <Ring weight="thin" className="ring-primary/40" />;
}
