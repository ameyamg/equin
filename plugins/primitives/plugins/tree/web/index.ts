import { Tree } from "./slots";
import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { TreeRowActions, treeRowTrailing } from "./internal/tree-row-actions";
export type { RowMenu, TreeRowActionsProps } from "./internal/tree-row-actions";
export { groupFoldAction, TreeRootAdd } from "./internal/tree-chrome";
export { TreeRowChrome } from "./internal/tree-row-chrome";
export type { TreeRowChromeProps } from "./internal/tree-row-chrome";
export { TreeColumnDisclosure, TreeLeading } from "./internal/tree-leading";
export type { TreeLeadingProps } from "./internal/tree-leading";
export { TreeDropZones } from "./internal/tree-drop-zones";
export type { TreeDropZonesProps } from "./internal/tree-drop-zones";
export { treeRowGestures } from "./internal/tree-row-gestures";
export type { RowSelectionClick } from "./internal/tree-row-gestures";
export { SPRING_OPEN_MS, useSpringOpen } from "./internal/use-spring-open";
export type { SpringOpen } from "./internal/use-spring-open";
export { TreeChildPlaceholder } from "./internal/tree-child-placeholder";
export { treeRowIndentStyle } from "./internal/tree-indent";
export { useTreeModel } from "./internal/use-tree-model";
export type {
  TreeModel,
  TreeModelArgs,
  TreeModelContext,
} from "./internal/use-tree-model";
export type { TreeFocus } from "./internal/types";
export type { TreeRowSelection } from "./internal/tree-keys";
export {
  TREE_ROW_GROUP,
  TreeDisclosureToggle,
} from "./internal/tree-disclosure-toggle";
export type { TreeDisclosureToggleProps } from "./internal/tree-disclosure-toggle";
export { Tree } from "./slots";
export type { TreeDisclosureContribution } from "./slots";
export {
  useTreeRow,
  TreeProvider,
  useTreeContext,
  useOptionalTreeContext,
  useOptionalRowControls,
  useRowControls,
  RowControlsProvider,
} from "./internal/use-tree-row";
export type {
  RowControls,
  TreeContextValue,
  TreeProviderModel,
  TreeProviderProps,
} from "./internal/use-tree-row";
export type { TreeItem } from "./internal/types";

export { flatExpandAll } from "./internal/flat-expand-all";
export type { FlatExpandAll } from "./internal/flat-expand-all";

export default {
  description:
    "Tree hierarchy utilities (buildTree, isDescendant, resolveDropParent), the tree model (useTreeModel: flattened visible lines, DnD, lazy children, keys — TreeProvider makes every tree a focus group, every row a stop, and draws a plain tree's lines itself through row-fold so a toggle folds; a renderer placing its rows itself, data-view's nested table, declares renderer=\"external\" and every tree row throws outside a fold) and the tree-row pieces a renderer composes (TreeRowChrome, TreeLeading, useTreeRow, TreeRowActions, TreeRootAdd, flatExpandAll).",
  contributions: [],
  slots: Tree,
} satisfies PluginDefinition;
