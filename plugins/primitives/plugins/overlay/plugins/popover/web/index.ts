import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  InlinePopover,
  type InlinePopoverProps,
} from "./internal/inline-popover";

export default {
  description:
    "Single-import wrapper for the Popover + Trigger + Content pattern with sensible defaults. With `layout` (flow | fill) the popover draws a surface part (Part.Panel, skin popover) itself: the content states no inset, header and footer are the panel's bars; `padding` / `rows` are the old body, kept for the sites not moved yet.",
  contributions: [],
} satisfies PluginDefinition;
