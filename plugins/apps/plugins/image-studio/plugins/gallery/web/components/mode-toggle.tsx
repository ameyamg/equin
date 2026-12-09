import type { ReactNode } from "react";
import { useDataViewControls } from "@plugins/primitives/plugins/data-view/web";
import { SegmentedControl } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { IMAGE_FEED_TYPE } from "./feed-view";

const MODES = [
  { id: "masonry", label: "Grid", icon: symbol("dashboard") },
  { id: IMAGE_FEED_TYPE, label: "Feed", icon: symbol("view-agenda") },
] as const;
type Mode = (typeof MODES)[number]["id"];

/**
 * Grid / Feed for the view on screen: switches the active view's own type
 * (merge-written, so its sort, grouping and zoom stay) — every view keeps the
 * mode it was last shown in.
 */
export function ModeToggle(): ReactNode {
  const { viewModel } = useDataViewControls();
  const active = viewModel.instances.find(
    (i) => i.instance.id === viewModel.activeId,
  );
  if (active === undefined) return null;
  const type = active.instance.type;
  const value: Mode | null =
    type === "masonry" || type === IMAGE_FEED_TYPE ? type : null;
  return (
    <SegmentedControl<Mode>
      label="Layout"
      variant="track"
      value={value}
      onChange={(next) =>
        viewModel.actions.updateView(
          active.instance.id,
          { type: next },
          { merge: true },
        )
      }
      options={MODES.map((m) => ({
        id: m.id,
        label: m.label,
        icon: <Icon icon={m.icon} />,
      }))}
    />
  );
}
