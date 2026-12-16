import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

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
    "Scroll-container layout primitive: <Scroll axis fill> owns overflow AND the flex-child fill policy (min-h-0 flex-1) as one role. <Scroll own> (or every Scroll under OwnScrollersBelow) is owned by auto-scroll's scroll owner — opt-in while the owner rolls out.",
  contributions: [],
} satisfies PluginDefinition;
