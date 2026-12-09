import type { ReactNode } from "react";
import { useDataViewControls } from "@plugins/primitives/plugins/data-view/web";
import { SegmentedControl } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { IMAGE_FEED_TYPE } from "./feed-view";

const MODES = [
  { id: "masonry", label: "Grid", icon: symbol("grid-view") },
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
  // The mockup's `.modes`: two glyphs in one track as tall as the toolbar's
  // other controls — the track's compact segments (xs), each named by its
  // tooltip.
  return (
    <ControlSizeProvider size="xs">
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
          tooltip: m.label,
          icon: <Icon icon={m.icon} />,
        }))}
      />
    </ControlSizeProvider>
  );
}
