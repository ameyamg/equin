import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { ScrollbarPressKeepsFocus } from "./internal/scrollbar-press";

export {
  OwnScrollersBelow,
  Scroll,
  scrollClasses,
  type ScrollProps,
  type ScrollAxis,
  type ScrollKeep,
} from "./internal/scroll";
export { useScrollsSideways } from "./internal/use-scrolls-sideways";
export type { SidewaysMark } from "./internal/use-scrolls-sideways";

export default {
  description:
    "Scroll-container layout primitive: <Scroll axis fill> owns overflow AND the flex-child fill policy (min-h-0 flex-1) as one role. <Scroll own> (or every Scroll under OwnScrollersBelow) is owned by auto-scroll's scroll owner — opt-in while the owner rolls out. A press on a scrollbar never moves the focus (ScrollbarPressKeepsFocus, once per page: an input beside a list keeps the typing through a thumb drag), and a vertical Scroll takes the focus on a press only while a focusable box around it (a popup) would take it instead.",
  contributions: [
    Core.Root({ component: ScrollbarPressKeepsFocus, scope: "page" }),
  ],
} satisfies PluginDefinition;
