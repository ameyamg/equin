import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { ScrollbarPressKeepsFocus } from "./internal/scrollbar-press";

export {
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
    "Scroll-container layout primitive: <Scroll axis fill> owns overflow AND the flex-child fill policy (min-h-0 flex-1) as one role. A vertical <Scroll> is owned by auto-scroll's scroll owner, unless declared unowned (its unowned prop, a reason from a closed set). A press on a scrollbar never moves the focus (ScrollbarPressKeepsFocus, once per page: an input beside a list keeps the typing through a thumb drag), and a vertical Scroll takes the focus on a press only while a focusable box around it (a popup) would take it instead.",
  contributions: [
    Core.Root({ component: ScrollbarPressKeepsFocus, scope: "page" }),
  ],
} satisfies PluginDefinition;
