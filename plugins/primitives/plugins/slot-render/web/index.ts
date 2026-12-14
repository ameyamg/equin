import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { SlotRender } from "./internal/slots";

export {
  defineRenderSlot,
  defineMountSlot,
  defineDispatchSlot,
  defineOrderedDispatchSlot,
  defineOrderedSlot,
  defineWrapperSlot,
  renderIsolated,
  renderAsContribution,
  RenderSlotSubIdContext,
} from "./internal/render-slot";
export type {
  RenderSlot,
  RenderSlotConfig,
  DerivedIdRenderSlot,
  MountSlot,
  MountComponent,
  MountSlotConfig,
  DispatchSlot,
  DispatchContribution,
  DispatchSlotConfig,
  DispatchFallback,
  DispatchFallbackKind,
  OrderedDispatchSlot,
  OrderedDispatchContribution,
  OrderedContribution,
  WrapperSlot,
  WrapperSlotConfig,
  WrapContribution,
} from "./internal/render-slot";
export { RenderCoreRoot, RenderScopeRoot } from "./internal/root-render";
export {
  useSlotLayout,
  useSlotOrder,
  slotLayoutItems,
} from "./internal/slot-order";
export { SlotItemLayout } from "./internal/item-layout";
export type { SlotItemOrientation } from "./internal/item-layout";
export { useDispatchOutcome } from "./internal/dispatch-outcome";
export { scopedOutDispatchSink } from "./internal/scoped-out-dispatch";
export type { ScopedOutDispatchFault } from "./internal/scoped-out-dispatch";
export type {
  DispatchOutcome,
  DispatchState,
} from "./internal/dispatch-outcome";
export type {
  SlotItemAttrsFn,
  SlotItemBox,
  SlotItemMiddleware,
  SlotListMiddleware,
  SlotOrder,
  SlotLayoutEntry,
  SlotLayoutItem,
  SlotLayoutNode,
  SlotLayoutKind,
  SlotLayoutMark,
  ItemsOnlySlot,
} from "./internal/types";
export { SlotRender } from "./internal/slots";

export default {
  description:
    "Typed rendering primitive for visual slots with auto-applied middleware (error boundaries, reorder).",
  loadBearing: true,
  contributions: [],
  slots: SlotRender,
} satisfies PluginDefinition;
