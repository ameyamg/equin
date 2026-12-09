import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  OVERSCAN_PX as VIRTUAL_ROWS_OVERSCAN_PX,
  VirtualRows,
  useVirtualRows,
  virtualKeyProps,
  unboundedWindowReportSink,
} from "./internal/virtual-rows";
export { offscreenSkipClass } from "./internal/offscreen-skip";
export type {
  VirtualRowsProps,
  UseVirtualRowsOptions,
  UseVirtualRowsResult,
  UnboundedWindowFault,
} from "./internal/virtual-rows";

export default {
  description:
    "Self-discovering windowed row renderer (@tanstack/react-virtual): renders only the rows intersecting the host's scroll viewport (+overscan) inside a full-height sizer, discovering the scroll container at runtime. Shared by data-view's list / gallery / icons views and data-table. A window whose scroller grows with its content draws only the part of it that shows (its box clipped by every clipping ancestor and the screen, followed through their scrolls; useVirtualRows' scrollToIndex scrolls the box that really scrolls), and the layout bug is reported through unboundedWindowReportSink. Plus offscreenSkipClass: content-visibility: auto for a mounted box sized from outside its content (a fixed-height line, an aspect-ratio cover), so the browser skips styling it while off screen.",
  contributions: [],
} satisfies PluginDefinition;
