import type { SealContributions } from "@plugins/framework/plugins/web-sdk/core";
import type { ViewSourceEntry, ViewTypeMeta } from "../../core";

/**
 * The view-types one source entry can offer, in order: that entry's
 * registered contributions ∩ its `views` whitelist, in the order the entry
 * lists its contributions — the view-type slot's reorder layout, read by the
 * host (`useSlotOrder`), never a number on the type.
 *
 * **The ONE gate.** Every place that picks or offers a type reads it — a new
 * view's type (`addView`: the first one), a source switch's coerced type
 * (`setViewSource`) and the active view's settings popover (`variantsFor`) —
 * so they cannot drift: a surface can never switch a view into a type it
 * could not have created.
 */
export function usableTypes<T extends ViewTypeMeta>(
  entry: ViewSourceEntry<T>,
): SealContributions<T>[] {
  return entry.contributions.filter((c) =>
    entry.views ? entry.views.includes(c.type) : true,
  );
}
