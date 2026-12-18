import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  Collapsible,
  CollapsibleProvider,
  CollapsibleTrigger,
  CollapsibleContent,
  CollapsibleChevron,
  FoldMotion,
  useCollapsibleContext,
} from "./internal/collapsible";
export type {
  CollapsibleProps,
  CollapsibleProviderProps,
  CollapsibleTriggerProps,
  CollapsibleContentProps,
  CollapsibleChevronProps,
  CollapsibleCtx,
  FoldMotionProps,
} from "./internal/collapsible";

export {
  useCollapsible,
  type CollapsibleTriggerControlProps,
  type CollapsibleTriggerBag,
  type CollapsibleContentBindProps,
  type CollapsibleWarmHandlers,
} from "./internal/use-collapsible";
export type {
  UseCollapsibleOptions,
  UseCollapsiblePartsOptions,
  UseCollapsibleReturn,
  UseCollapsiblePartsReturn,
} from "./internal/use-collapsible";
export type { FoldToken } from "./internal/fold-token";
export { unanimatedDisclosureSink } from "./internal/fold-check";
export type {
  UnanimatedDisclosureCause,
  UnanimatedDisclosureFault,
} from "./internal/fold-check";

export { FoldSwap } from "./internal/fold-swap";
export type { FoldSwapProps } from "./internal/fold-swap";

export { PinnedFold } from "./internal/pinned-fold";
export type { PinnedFoldProps } from "./internal/pinned-fold";

export { startFold } from "./internal/fold-clock";

export { useExpandAll } from "./internal/use-expand-all";
export type { UseExpandAllReturn } from "./internal/use-expand-all";

export { ExpandAllButton } from "./internal/expand-all-button";
export type { ExpandAllButtonProps } from "./internal/expand-all-button";

export default {
  description:
    "Accessible collapsible primitive with controlled/uncontrolled support and a built-in chevron indicator. Compound components for standard layouts; useCollapsible hook for custom triggers.",
  contributions: [],
} satisfies PluginDefinition;
