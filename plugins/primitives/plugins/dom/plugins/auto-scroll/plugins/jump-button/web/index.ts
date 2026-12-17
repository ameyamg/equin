import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { JumpToBottomButton } from "./jump-to-bottom-button";
export type {
  JumpToBottomButtonProps,
  JumpToBottomView,
} from "./jump-to-bottom-button";

export default {
  description:
    "JumpToBottomButton: the floating 'Jump to bottom' button a stick-to-bottom follower (auto-scroll's useStickyScroll) shows while its reader is parked above the end. A child of auto-scroll because it is drawn with ui-kit's Button: auto-scroll itself imports nothing of ui-kit, so ui-kit's own scrollers can be owned by the scroll owner without an import cycle.",
  contributions: [],
} satisfies PluginDefinition;
