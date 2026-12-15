import type { ReactNode } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/** The room above a strip: what separates it from the sidebar item over it. */
const LEAD_CLASS = {
  none: undefined,
  /** The sidebar's pitch between two stacked items. */
  item: "pt-2xs",
  /** The room that opens a new group of the sidebar. */
  group: "pt-sm",
} as const;

/**
 * A strip of an app's own in the sidebar, outside any `SidebarMenu`: a search
 * field, a lone action row, a switcher line over a list.
 *
 * The sidebar hands its inset on (its region owes it; the menus, the DataView
 * bands and this strip each pay it), so a strip stands on the same edge as the
 * nav rows by being one, and the app writes no edge. It pays what the sidebar
 * still owes through the surface parts' `text` placement (`part-at-text`,
 * the edge protocol) and states nothing else: no width, no inline padding.
 *
 * `lead` is the room above it, in the sidebar's own two words (never a step):
 * `item` after another item, `group` where it opens a group.
 */
export function SidebarStrip({
  lead = "none",
  children,
}: {
  lead?: keyof typeof LEAD_CLASS;
  children: ReactNode;
}) {
  return <div className={cn("part-at-text", LEAD_CLASS[lead])}>{children}</div>;
}
