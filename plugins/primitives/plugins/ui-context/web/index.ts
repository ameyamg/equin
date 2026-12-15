import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export type {
  ContributionNodeAttrs,
  RegionNodeAttrs,
} from "./internal/lineage-attrs";
export {
  appendLineage,
  BOXLESS_ATTR,
  contributionNodeAttrs,
  LINEAGE_ATTR,
  NODE_ATTR,
  readLineageNode,
  regionNodeAttrs,
} from "./internal/lineage-attrs";
export { collectLineage } from "./internal/collect-lineage";
export { collectLineageMeta } from "./internal/collect-lineage-meta";
export { lineageOrigin } from "./internal/lineage-origin";
export { collectMeta } from "./internal/collect-meta";
export type {
  RecordDescription,
  RecordRef,
  RecordScope,
} from "./internal/record";
export {
  collectRecord,
  RECORD_KEY_ATTR,
  useRecordScope,
} from "./internal/record";
export type {
  CollectOutlineOptions,
  UiOutline,
  UiOutlineEntry,
} from "./internal/outline";
export {
  collectOutline,
  DEFAULT_OUTLINE_LIMIT,
  formatOutline,
} from "./internal/outline";
export type {
  UiContextNear,
  UiContextRef,
  UiContextResolution,
} from "./internal/resolve";
export { resolveUiContext } from "./internal/resolve";
export {
  isBoxlessMarker,
  nearestOwner,
  nearestSource,
} from "./internal/marker-walk";
export { UiRegion } from "./internal/ui-region";
export type {
  FramePickHandlers,
  FramePickHover,
  PickableFrame,
} from "./internal/pickable-frames";
export {
  PICKABLE_FRAME_ATTR,
  pickableFrames,
  registerPickableFrame,
  watchPickableFrames,
} from "./internal/pickable-frames";

export default {
  description:
    "The UI-context lineage: the node model (contribution | region), its DOM attribute grammar, the portal-crossing chain helpers, the <UiRegion> producer, the collectLineage walk, and the record a picked element belongs to (useRecordScope / collectRecord: a row's data-row-key described by its nearest registered scope), the <ui-context> token (collectMeta / serialize / parse), the page outline (collectOutline / formatOutline: every shown named control as its { path, element } pair) with its inverse resolveUiContext (found / ambiguous / gone), and the pickable-frame registry (registerPickableFrame: a frame whose document picks for itself while the picker is armed, so a pick can name an element inside it as the token's in-frame part). A neutral leaf so both the element picker (its element-picker sub-plugin) and reports/render-loop can ask 'what composed this element?' without either depending on the other.",
  contributions: [],
} satisfies PluginDefinition;
