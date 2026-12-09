import type { ReactNode } from "react";
import { ControlPanel } from "@plugins/primitives/plugins/css/plugins/control-panel/web";
import { Slider } from "@plugins/primitives/plugins/css/plugins/slider/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  useDataViewControls,
  type DataViewControlsContextValue,
} from "@plugins/primitives/plugins/data-view/web";
import { viewKeepOf } from "@plugins/primitives/plugins/data-view/core";
import {
  MASONRY_ZOOM_DEFAULT,
  MASONRY_ZOOM_MAX,
  MASONRY_ZOOM_MIN,
  clampZoom,
} from "../../core";
import { setLiveZoom, useLiveZoom } from "../internal/zoom-store";

const smallIcon = symbol("photo-size-select-small");
const largeIcon = symbol("photo-size-select-large");

/** The view type this setting sizes. */
export const MASONRY_TYPE = "masonry";

/** Whether the active view is a masonry (the setting's `isApplicable`). */
export function activeIsMasonry(ctx: DataViewControlsContextValue): boolean {
  return (
    ctx.viewModel.instances.find((i) => i.instance.id === ctx.activeViewId)
      ?.instance.type === MASONRY_TYPE
  );
}

/** The active masonry's saved zoom, from its config row. */
function savedZoom(ctx: DataViewControlsContextValue): number {
  const resolved = ctx.viewModel.instances.find(
    (i) => i.instance.id === ctx.activeViewId,
  );
  const options = resolved?.instance.options as { zoom?: unknown } | undefined;
  return typeof options?.zoom === "number"
    ? clampZoom(options.zoom)
    : MASONRY_ZOOM_DEFAULT;
}

/** What the setting reads as a promoted toolbar control: the size, in px. */
export function describeZoom(ctx: DataViewControlsContextValue): string | null {
  const z = savedZoom(ctx);
  return z === MASONRY_ZOOM_DEFAULT ? null : `${Math.round(z)} px`;
}

/**
 * The masonry's Thumbnail size: a slider over the zoom, from a contact sheet
 * to large tiles. It moves the view live (the zoom store the view reads,
 * keyed like the view's `keep`) and saves into the view's config row once
 * the slider rests — the same path a ⌘-scroll or pinch takes.
 */
export function ZoomSetting(): ReactNode {
  return (
    <ControlPanel.Section label="Thumbnail size">
      <Stack direction="row" gap="sm" align="center">
        <Icon icon={smallIcon} />
        <Fill>
          <ZoomSlider />
        </Fill>
        <Icon icon={largeIcon} />
      </Stack>
    </ControlPanel.Section>
  );
}

/**
 * The same slider drawn in the toolbar itself (the setting's
 * `promote.inline`): the small and large glyphs faint either side of a
 * short track, so the size is changed while the tiles are in view.
 */
export function ZoomInline(): ReactNode {
  return (
    <Stack
      direction="row"
      gap="2xs"
      align="center"
      className="text-faint-foreground"
    >
      <Icon icon={smallIcon} />
      <ZoomSlider className="w-toolbar-slider" />
      <Icon icon={largeIcon} />
    </Stack>
  );
}

/** The slider over the active masonry's zoom, live, saved once it rests. */
function ZoomSlider({ className }: { className?: string }): ReactNode {
  const ctx = useDataViewControls();
  // The view's own `keep`: the store both read is keyed by it.
  const key = viewKeepOf(ctx.storageKey, ctx.activeViewId);
  const live = useLiveZoom(key);
  const zoom = live ?? savedZoom(ctx);
  const viewId = ctx.activeViewId;
  const save = (z: number) =>
    ctx.viewModel.actions.updateView(
      viewId,
      { type: MASONRY_TYPE, zoom: z },
      { merge: true },
    );
  return (
    <Slider
      value={zoom}
      min={MASONRY_ZOOM_MIN}
      max={MASONRY_ZOOM_MAX}
      step={1}
      onValueChange={(z) => setLiveZoom(key, z, save)}
      aria-label="Thumbnail size"
      {...(className === undefined ? {} : { className })}
    />
  );
}
