import { defineReportSink } from "@plugins/primitives/plugins/report-sink/core";
import { prefersReducedMotion } from "@plugins/primitives/plugins/css/plugins/motion/web";
import { foldRegionId, foldsUnder, type FoldToken } from "./fold-token";

/**
 * The fold check: when a collapsible flips closed → open, a `FoldMotion`
 * holding its fold token must have been mounted to see the flip — that is
 * what unfolds the content with motion. Otherwise the trigger opened onto
 * content that appeared in one frame.
 *
 * Compensates for: `useCollapsible` hands out `open`, which legitimate readers
 * need (a chevron, a label, a socket enabled only while open), so content can
 * be gated on it in any spelling — across components, through a derived
 * local, behind an early return or a loading branch — and no type or lint
 * can follow every one (task-1797347932-nyb2mp,
 * research/2026-12-15-global-disclosure-fold-structural.md).
 *
 * - `no-fold`: no `FoldMotion` holds the token after the flip — the content
 *   bag was never spread on one, or the one it was spread on is not rendered
 *   (a loading branch, `{open && …}` around it).
 * - `mounted-open`: a `FoldMotion` holds it, but mounted already open in the
 *   flip's own commit — it is itself gated on `open` somewhere above it.
 */
export type UnanimatedDisclosureCause = "no-fold" | "mounted-open";

/** One trigger that opened onto no fold, as the collapsible saw it. */
export interface UnanimatedDisclosureFault {
  cause: UnanimatedDisclosureCause;
  /** The region id the trigger's `aria-controls` names. */
  regionId: string;
  /**
   * The trigger: the element whose `aria-controls` names the region, read
   * when the check ran. `null` when no element names it (the trigger bag was
   * not spread on a host, or picked apart without `aria-controls`).
   */
  trigger: Element | null;
}

/**
 * Where an unanimated disclosure goes. `reports/unanimated-disclosure` drains
 * it into a report; with nothing registered `emit` only holds a bounded
 * backlog. Carried as an element so the collector — which may read the app's
 * lineage attributes, which this primitive must not — reads what it needs.
 */
export const unanimatedDisclosureSink =
  defineReportSink<UnanimatedDisclosureFault>(
    "primitives/plugins/collapsible:unanimatedDisclosureSink",
  );

/**
 * Checks one region after its collapsible flipped to open, once every layout
 * effect of the flip's commit has run (so every `FoldMotion` that rendered in
 * it is registered). Reports, never throws: the content is still shown.
 */
export function checkFoldAfterOpen(token: FoldToken): void {
  // No motion wanted: a fold lands in one frame anyway, so there is nothing
  // the user misses and nothing to tell apart.
  if (prefersReducedMotion()) return;
  const folds = [...foldsUnder(token)];
  if (folds.some((entry) => entry.open && entry.opened)) return;
  const cause: UnanimatedDisclosureCause =
    folds.length === 0 ? "no-fold" : "mounted-open";
  const regionId = foldRegionId(token);
  const trigger = triggerOf(regionId);
  if (import.meta.env.DEV)
    console.error(
      `collapsible: a trigger opened onto content that did not fold (${cause}): ${
        cause === "no-fold"
          ? "no <FoldMotion {...contentProps}> was rendered for it"
          : "its <FoldMotion> mounted already open — it is gated on `open` above it"
      }. Render the FoldMotion whenever the trigger is drawn and let it fold. Compensates for: useCollapsible hands out \`open\`, so content can be gated on it in any spelling (task-1797347932-nyb2mp).`,
      trigger,
    );
  unanimatedDisclosureSink.emit({ cause, regionId, trigger });
}

/** The element whose `aria-controls` lists `regionId` (an id list). */
function triggerOf(regionId: string): Element | null {
  if (typeof document === "undefined") return null;
  for (const el of document.querySelectorAll("[aria-controls]"))
    if (
      (el.getAttribute("aria-controls") ?? "").split(/\s+/).includes(regionId)
    )
      return el;
  return null;
}
