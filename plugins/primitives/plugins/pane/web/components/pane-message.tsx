import type { ReactNode } from "react";

/**
 * A message standing in for a pane's content — a loading, empty, missing or
 * failed state — the one owner of where such a message sits in any pane.
 *
 * Inline, it pays what the pane's body still owes (`part-at-text`, the surface
 * parts' `text` placement): in a `fill` body, and in a `<Part.StandIn>`, that
 * is the pane's own text edge; in a body that already paid (a `flow` or `page` region beside
 * other content) it pays nothing and stands on that content's edge. Block, it
 * adds nothing: the message's room above and below is its own
 * (`Placeholder`'s), so a message sits the same distance under every pane
 * header.
 *
 * A render arm that is only a state renders `<PaneChrome pane={…} layout={…}>`
 * with the `PaneMessage` in a `<Part.StandIn>` (or directly, in a `fill`
 * pane): the body is `fill` either way, so no region's block padding stacks
 * on the message's own
 * (research/2026-11-09-global-surface-owned-inset.md, slice 3).
 */
export function PaneMessage({ children }: { children: ReactNode }) {
  return <div className="part-at-text">{children}</div>;
}
