import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  InlinePopover,
  type InlinePopoverProps,
} from "./internal/inline-popover";

export default {
  description:
    "Single-import wrapper for the Popover + Trigger + Content pattern with sensible defaults. With `layout` (flow | fill) the popover draws a surface part (Part.Panel, skin popover) itself: the content states no inset, header and footer are the panel's bars; `rows` / `snug` / `picker` / `capsule` draw ui-kit's popover body on that layout. It takes no padding step.",
  contributions: [],
} satisfies PluginDefinition;
