import { LiveRowScope } from "@plugins/network/plugins/live/web";
import { treeIndentVar } from "@plugins/ui/plugins/tokens/plugins/density/web";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import {
  DataTable,
  DATA_TABLE_VIRTUALIZE_THRESHOLD,
  type ColumnDef,
  type DataTableGroup,
  type DataTableRowDecoration,
  type DataTableTree,
} from "@plugins/primitives/plugins/data-table/web";
import {
  DataViewGroupHeader,
  useSectionHeaderFocus,
  DROP_TARGET_RING,
  drawnFields,
  DROP_TARGET_WASH,
  DropBackground,
  EditableTreeLabel,
  FieldCell,
  FieldPresentationProvider,
  fieldAlign,
  wearsTimeInk,
  leadingSlot,
  readFallback,
  rowToneClass,
  usePlacement,
  useHierarchyTree,
  useRowDropState,
  useItemActionZones,
  useRowDnd,
  useResolveCell,
  useResolveCellEditor,
  useIsChipField,
  DATA_VIEW_HEADER_OFFSET_VAR,
  type DataViewRenderProps,
  type FieldDef,
  type ItemActionsDescriptor,
  type ItemActionZones,
  type ProjectedRow,
  type RowDnd,
  type RowDragConfig,
  type RowSelectionConfig,
  type ViewRowDropConfig,
} from "@plugins/primitives/plugins/data-view/web";
import {
  useEventCallback,
  useLatestSelector,
  useLatestStore,
  type LatestStore,
} from "@plugins/primitives/plugins/latest-ref/web";
import {
  nextRowSelection,
  treeLineKey,
  type FlatTreeLine,
  type RowMenuHelpers,
} from "@plugins/primitives/plugins/tree/core";
import {
  groupFoldAction,
  treeRowTrailing,
  RowControlsProvider,
  TreeChildPlaceholder,
  TreeDropZones,
  TREE_ROW_GROUP,
  TreeLeading,
  TreeProvider,
  TreeRootAdd,
  TreeRowActions,
  useRowControls,
  type RowSelectionClick,
  flatExpandAll,
  useSpringOpen,
  treeRowGestures,
  treeRowIndentStyle,
  useTreeContext,
  useTreeModel,
  useTreeRow,
} from "@plugins/primitives/plugins/tree/web";
import { RankReorderDndContext } from "@plugins/primitives/plugins/rank-reorder/web";
import { useJoinedRef } from "@plugins/primitives/plugins/dom/plugins/focus-group/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Clip } from "@plugins/primitives/plugins/css/plugins/clip/web";
import type { ViewSlots } from "@plugins/primitives/plugins/data-view/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { TableViewOptions } from "../../core";
import { mapPrimary } from "../internal/map-primary";
import { tableHeaderOption } from "../internal/column-captions";
import { columnLayout, TITLE_COLUMN_WIDTH } from "../internal/column-layout";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useIsPhone } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import {
  PhoneTitleCell,
  phoneMetaFields,
  type PhoneMeta,
} from "../internal/title-cell";

/**
 * The slots a nested table draws: the lead in the tree head's icon box (a
 * glyph), the title as the label column, then the trailing columns and the
 * edge. No `afterTitle` / `line2`: a tree row is one line, and anything drawn
 * after a label of varying length lands at a different x on every row — so a
 * mark or a subtitle falls through the recipe to an aligned `trail` column.
 */
const NESTED_SLOTS: ViewSlots = {
  lead: { capacity: 1, form: "glyph" },
  title: { capacity: 1 },
  trail: {},
  edge: { capacity: 1 },
};

const linkIcon = symbol("link");

/** A phone's tree indent: a shallow step per level (the theme's — 24px in the
 *  file explorer — would eat a 390px row's title by the third level). */
const PHONE_INDENT = treeIndentVar.style("0.75rem");

/** The widest a row's `trailing` gets before it clips (see its use). */
const TRAILING_CAP = { maxWidth: "12rem" } as const;

type Row = ProjectedRow<unknown>;
/** One painted line of the nested table: a row, or a lazy placeholder child. */
type Line = FlatTreeLine<Row>;
type NodeLine = Extract<Line, { kind: "node" }>;

/** A line's key: the tree's own (`treeLineKey`) — a row's is its node id
 *  (the DataView row key, or an alias's projection id), a placeholder's is
 *  derived from its parent's, NUL-prefixed so it can never be a row key. The
 *  window's item keys are thereby the rows' focus keys, so the window mounts
 *  the row a key moves to. */
const lineKey: (line: Line) => string = treeLineKey;

/** The node a line belongs to: its own, or the open parent a placeholder
 *  stands under. */
function lineOwner(line: Line): Row {
  return line.kind === "node" ? line.node : line.parent;
}

/**
 * The first cell's tree head: the indent (the tree row's own split between
 * pill and content, so the guides sit where they sit in the tree), the guides,
 * the disclosure (the contributed `Tree.Disclosure` variant when the row has an
 * icon), then the cell. A reference (alias) row ends in a link glyph.
 */
function TreeHead({
  line,
  icon,
  pillInRow,
  children,
}: {
  line: NodeLine;
  icon: ReactNode;
  /**
   * The row's own box carries the pill's per-depth step (`outline`: the
   * table moves the row by `DataTableTree.pillIndent`), so the head pays only
   * the content's share of the indent. Else (a ruled `grid` row) the head
   * pays all of it.
   */
  pillInRow: boolean;
  children: ReactNode;
}): ReactNode {
  // The row's own controls (the decoration publishes them around the row),
  // so the head re-renders with its row, never with the tree.
  const { hasChildren, isOpen, toggleExpanded } = useRowControls();
  const { guides } = useTreeContext<Row>();
  const { node, depth } = line;
  return (
    <Stack
      direction="row"
      align="center"
      gap="none"
      // `relative`: the box the guides are placed in. `min-w-0`: the cell, a
      // truncating leaf, may shrink inside it. `overflow-hidden`: a deep row
      // whose indent outgrows the track is cut at the track's edge instead of
      // painting over the next column — the inline axis only, and as `clip`
      // (not `hidden`, which would also clip the block axis and make the head
      // scrollable): the chevron's touch hit area (44px around its 20px box,
      // `hit-area`) is taller than the head, and stays whole. Where the
      // browser has `overflow-clip-margin` (Chrome; it applies only when both
      // axes clip), both axes clip and, on touch, the edge sits that area's
      // reach outside the head, so the area is whole both ways; elsewhere
      // (Safari) only the inline axis clips. No calc() is taken there: 0.75rem
      // is (--hit-min 2.75rem - 1.25rem) / 2. A mouse keeps the exact edge.
      // eslint-disable-next-line layout/no-adhoc-layout -- the tree head is the first grid cell's box: the guides' positioning context, shrinkable so the label truncates, clipped to its track
      className="relative min-w-0 overflow-x-clip overflow-y-visible supports-[overflow-clip-margin:0.75rem]:overflow-y-clip touch:[overflow-clip-margin:0.75rem] gap-tree-row"
      style={
        pillInRow
          ? { paddingLeft: treeRowIndentStyle(depth).paddingLeft }
          : treeRowIndentStyle(depth)
      }
    >
      <TreeLeading
        depth={depth}
        hasChildren={hasChildren}
        isOpen={isOpen}
        onToggle={toggleExpanded}
        icon={icon}
        guides={guides}
      />
      {/* The cell and the alias mark as one box: in an icon rail it leaves
          the layout (`sr-only`, so it still names the row) and the head is
          its glyph; else no box at all (`contents`). */}
      <div className="contents rail:block rail:sr-only">
        {children}
        {node.alias && (
          <Icon icon={linkIcon} className="size-3.5 text-muted-foreground" />
        )}
      </div>
    </Stack>
  );
}

/**
 * What a nested table's row decoration reads: the view's per-render inputs,
 * handed down as one context value so the decoration hook is a module
 * constant (a hook declared inside the view was a new `useRowDecoration` on
 * every render — re-rendering every row — and kept the React Compiler off
 * the whole view).
 */
interface NestedRowContextValue {
  rowAccent: TableViewOptions<unknown>["rowAccent"];
  /** The rows drag to reorder. On touch in a checkbox-selection view the
   *  hold selects at rest and drags in selection mode (multi-select's
   *  `useTouchSelection` owns the hold until then). */
  canReorder: boolean;
  canCreate: boolean;
  dnd: RowDnd<unknown> | null;
  rowSelection: RowSelectionConfig | undefined;
  /** The painted order, read at a click (a range selection). */
  orderedIds: () => readonly string[];
  revealed: ItemActionZones<unknown>["cluster"]["revealed"];
  rowMenu: TableViewOptions<unknown>["rowMenu"];
  /** An outline's top-level rows stand apart (see the view). */
  rootGap: boolean;
  /** The first painted line's key — the one root that takes no gap — read
   *  per row, so a new first line re-renders the two rows it concerns. */
  firstLineKey: LatestStore<string | null>;
}

const NestedRowContext = createContext<NestedRowContextValue | null>(null);

function useNestedRowContext(): NestedRowContextValue {
  const ctx = use(NestedRowContext);
  if (ctx === null)
    throw new Error(
      "A nested table row's decoration ran outside its NestedTableView",
    );
  return ctx;
}

/** A selectable row's gesture handler: the next selection over the painted
 *  order, read at the gesture. */
function selectionGesture(
  rowSelection: RowSelectionConfig,
  id: string,
  orderedIds: () => readonly string[],
): (gesture: RowSelectionClick) => void {
  return (gesture) => {
    const next = nextRowSelection(
      rowSelection,
      { kind: gesture, id },
      orderedIds(),
    );
    if (next !== rowSelection) rowSelection.onChange(next);
  };
}

/**
 * Per-row decoration HOOK (called inside DataTable's row component): the
 * row is a tree row — its controls (`useTreeRow`: drag source, the
 * before / after / into droppables, the reveal), gestures (select, link,
 * open), ARIA and `data-tree-*` attributes, and its drop zones. Only node
 * lines reach it: a placeholder is a full-span line, never a decorated row.
 */
function useNestedRowDecoration(
  line: Line,
  key: string,
): DataTableRowDecoration | undefined {
  const {
    rowAccent,
    canReorder,
    canCreate,
    dnd,
    rowSelection,
    orderedIds,
    revealed,
    rowMenu,
    rootGap,
    firstLineKey,
  } = useNestedRowContext();
  const isFirstLine = useLatestSelector(firstLineKey, (k) => k === key);
  const node = (line as NodeLine).node;
  const controls = useTreeRow(node);
  const accent = rowAccent?.(node.__row);
  const { childRef, dragSource } = controls;
  // A reference row has no position of its own: never a drag source.
  const draggable = canReorder && !node.alias;
  // A native drag / drop row (`rowDrag` / `rowDrop`); an alias is neither.
  const native = dnd && !node.alias ? dnd.rowProps(node.id, node.__row) : null;
  // `into`: the drop goes into this row; `inside`: into the folder holding it.
  const dropState = useRowDropState(dnd, node.id);
  const isDropTarget = dropState === "into";
  // In a row selection, this row's own membership is its highlight.
  const isSelected = rowSelection
    ? rowSelection.selected.has(node.id)
    : controls.isSelected;
  const dragRef = dragSource.ref;
  const rowRef = useCallback(
    (el: HTMLElement | null) => {
      childRef(el);
      if (draggable) dragRef(el);
    },
    [childRef, dragRef, draggable],
  );
  // Every row is a stop of the tree's focus group: its keys come with it.
  const { ref: stopRef, ...gestures } = treeRowGestures({
    stop: controls.stop,
    onSelect: controls.select,
    selectHref: controls.selectHref,
    onOpen: controls.open,
    clickOpens: controls.clickOpens,
    drag: draggable
      ? { attributes: dragSource.attributes, listeners: dragSource.listeners }
      : undefined,
    selection:
      rowSelection && !node.alias
        ? selectionGesture(rowSelection, node.id, orderedIds)
        : undefined,
  });
  // The row's revealed cluster, from its own controls (`treeRowTrailing`,
  // the one `RowChrome` uses): `null` when it offers nothing, so no empty
  // cluster mounts on it. An alias has none.
  let actions: ReactNode = null;
  if (!node.alias) {
    const trailing = treeRowTrailing({
      actions: revealed?.({
        row: node.__row,
        hasChildren: node.children.length > 0,
      }),
      menu: rowMenu
        ? (helpers: RowMenuHelpers) => rowMenu(helpers, node.__row)
        : undefined,
      childCount: node.children.length,
      controls,
      canCreate,
    });
    actions = trailing ?? null;
  }
  const ref = useJoinedRef<HTMLElement>(rowRef, stopRef);
  return {
    ref,
    actions,
    props: {
      ...gestures,
      ...native,
      role: "row",
      "aria-level": (line as NodeLine).depth + 1,
      "aria-expanded": controls.hasChildren ? controls.isOpen : undefined,
      "aria-selected": isSelected,
      "data-tree-row": true,
      "data-tree-id": node.id,
      // An alias is a second drawing of a row the real node already marks.
      "data-row-key": node.alias ? undefined : node.id,
    },
    className: cn(
      // The named group the disclosure's hover reveal reads.
      TREE_ROW_GROUP,
      // A press-and-drag across rows is a row gesture (a selection, a
      // drag), never a text selection. An inline editor in the row is a
      // form control and keeps its own.
      "select-none",
      // Every row is a stop, walked with the arrow keys: the row the keys
      // are on must show it.
      "focus-ring",
      controls.isDragging && "opacity-40",
      (controls.isOverChild || isDropTarget) && DROP_TARGET_RING,
      (isDropTarget || dropState === "inside") && DROP_TARGET_WASH,
    ),
    // A nested row sits flush on its parent; a root stands apart.
    style:
      rootGap && (line as NodeLine).depth === 0 && !isFirstLine
        ? { marginTop: "var(--tree-root-gap)" }
        : undefined,
    // A drop onto the row nests under it: the row reads highlighted.
    highlighted: controls.isOverChild || isDropTarget,
    selected: rowSelection ? isSelected : undefined,
    // Everything in the row reads its controls, as inside a `RowChrome`:
    // the trailing cluster, and any cell or item action asking
    // `useOptionalRowControls`.
    // …and every live read in it follows the row onto and off the screen
    // (`LiveRowScope`) — an alias's reads follow no row of its own: it is
    // a second drawing of a row the real node draws.
    provide: (content) => (
      <RowControlsProvider value={controls}>
        {node.alias ? (
          content
        ) : (
          <LiveRowScope rowKey={node.id}>{content}</LiveRowScope>
        )}
      </RowControlsProvider>
    ),
    overlay: (
      <>
        {accent != null && (
          // eslint-disable-next-line layout/no-adhoc-layout -- full-bleed accent wash painted over the row (RowChrome's own accent layer)
          <div aria-hidden className="pointer-events-none absolute inset-0">
            {accent}
          </div>
        )}
        <TreeDropZones
          beforeRef={controls.beforeRef}
          afterRef={controls.afterRef}
          isOverBefore={controls.isOverBefore}
          isOverAfter={controls.isOverAfter}
        />
      </>
    ),
  };
}

/**
 * The decoration every nested table's rows wear, bound once: the view hands
 * `DataTable` this constant, so the rows' hook never changes identity (and the
 * view itself never names a hook as a value, which the React Compiler
 * refuses to compile).
 */
const NESTED_ROW_DECORATION = { useRowDecoration: useNestedRowDecoration };

/**
 * The table view over a hierarchical source: rows nest. The shared hierarchy
 * pipeline (`useHierarchyTree` — projection with aliases, the filter under its
 * `filterScope`, a stable global sort, i.e. a sort within each sibling group)
 * feeds the tree primitive's model, whose flattened visible lines become the
 * table's rows. The table never builds a tree; it draws `model.flat` with the
 * tree's own pieces: `TreeLeading` in the first cell, `useTreeRow` +
 * `treeRowGestures` (with the row's stop) + `TreeDropZones` on each row
 * through `useRowDecoration`, the keys from `TreeProvider` (every row a stop of
 * the tree's focus group), the lazy placeholder as a full-span line.
 *
 * It bypasses `useDataViewSections`: no flat sort (the sort is per sibling
 * group), no fold, no aggregate, no paging of its own (a live tree's root
 * window is paged by the body's footer, each level by its "Load more" line)
 * and no flat manual order — a nested row's order is its rank, reordered by the
 * tree's own drag (before / after / into), which any sort suspends.
 */
export function NestedTableView(
  props: DataViewRenderProps<unknown>,
): ReactNode {
  // Documented cast boundary: `options` is `viewOptions.table`, opaque to the
  // host; `fields` / `itemActions` arrive type-erased.
  const options = useMemo(
    () => (props.options ?? {}) as TableViewOptions<unknown>,
    [props.options],
  );
  const fields = props.fields as FieldDef<unknown>[];
  const itemActions = props.itemActions as
    ItemActionsDescriptor<unknown> | undefined;
  const resolveCell = useResolveCell();
  const resolveEditor = useResolveCellEditor();
  const isChipField = useIsChipField();
  // Where focus falls when a section folds away its focused row.
  const headerFocus = useSectionHeaderFocus();
  // A phone draws each row in ONE column: the title wrapping onto two lines,
  // every other column a read-only meta line under it (`PhoneTitleCell`). A
  // 390px screen cannot hold the columns side by side: the title was cut to
  // a few letters, or the table ran off-screen.
  const phone = useIsPhone();
  // An outline is a tree's look: like a tree row, it reserves no permanent
  // region for actions (a sidebar's labels keep the width), so the persistent
  // zone demotes to the hover cluster there.
  // Columns are the view's placement. The lead renders in the tree head's
  // icon slot; the title is the label column; trail and edge are the columns.
  const placement = usePlacement(
    fields,
    props.state.properties,
    props.placement,
    NESTED_SLOTS,
  );
  const { slots } = placement;
  const editFields = useMemo(() => drawnFields(placement), [placement]);
  const {
    cluster: { atRest: persistent, revealed },
  } = useItemActionZones(itemActions, {
    hasPersistentSlot: options.presentation !== "outline",
    hasPrimarySlot: false,
    editFields,
  });
  const leadingField = slots.lead[0];
  const primaryField = slots.title[0];
  const columnFields = useMemo(
    () => [...slots.title, ...slots.trail, ...slots.edge],
    [slots],
  );
  // An alias (reference) row is read-only: its cells draw without editors.
  const readOnlyFields = useMemo(
    () =>
      new Map(
        columnFields.map((f) => [
          f.id,
          { ...f, onEdit: undefined, onEditValues: undefined },
        ]),
      ),
    [columnFields],
  );

  // An outline is a row view (a tree's look), so its terms present as one:
  // quiet chips, and the value most rows share left out. Its label is the
  // row's identity, never a candidate.
  const termFields = useMemo(() => [...slots.trail, ...slots.edge], [slots]);
  // A phone row's meta line: every column after the first, read-only.
  const phoneMeta = useMemo(
    (): PhoneMeta | null =>
      phone
        ? {
            fields: phoneMetaFields(columnFields.slice(1)),
            isChip: columnFields.slice(1).map((f) => isChipField(f)),
            resolveCell,
            resolveEditor,
          }
        : null,
    [phone, columnFields, isChipField, resolveCell, resolveEditor],
  );

  const hierarchy = useHierarchyTree({ props, primaryField, options });
  const { treeArgs } = hierarchy;
  // Finder-style selection, native drag and drop: type-erased like `options`.
  const rowSelection = props.rowSelection;
  const rowDrag = props.rowDrag as RowDragConfig<unknown> | undefined;
  const rowDrop = props.rowDrop as ViewRowDropConfig<unknown> | undefined;
  const treeRowSelection = useMemo(
    () =>
      rowSelection && {
        state: rowSelection,
        onChange: rowSelection.onChange,
      },
    [rowSelection],
  );
  const model = useTreeModel({
    ...treeArgs,
    rows: hierarchy.rows,
    search: hierarchy.search,
    rootId: options.rootId,
    guides: options.guides,
    multiSelect: !!props.selection,
    // A surface whose row opens something (an open gesture) or keeps a row
    // selection is a SELECTION: an arrow selects the row it lands on, Enter
    // opens (the file explorer). Otherwise — a navigation tree, whose
    // select opens a pane — an arrow only moves focus, Enter activates.
    selectionFollowsFocus: !!treeArgs.onOpen || !!rowSelection,
    rowSelection: treeRowSelection,
  });
  const { canReorder, canCreate } = model.context;
  if (rowDrag && canReorder) {
    throw new Error(
      "DataView nested table: `rowDrag` and `hierarchy.onMove` both claim the row's drag — " +
        "a native drag carries rows elsewhere, a reorder moves them in the tree. Pass one.",
    );
  }

  // The painted node lines by id: what a drag carries, and where a spring
  // folder sits in the tree.
  const nodeById = useMemo(() => {
    const map = new Map<string, NodeLine["node"]>();
    for (const line of model.flat) {
      if (line.kind === "node") map.set(line.node.id, line.node);
    }
    return map;
  }, [model.flat]);
  const parentOf = useMemo(
    () => new Map(hierarchy.rows.map((r) => [r.id, r.parentId])),
    [hierarchy.rows],
  );
  const lazyChildren = treeArgs.lazyChildren;
  const springOpen = useSpringOpen({
    delayMs: rowDrop?.springOpenMs,
    setExpanded: props.setExpanded,
    isWithin: (id, ancestorId) => {
      for (
        let cur: string | null | undefined = id;
        cur;
        cur = parentOf.get(cur)
      ) {
        if (cur === ancestorId) return true;
      }
      return false;
    },
  });
  const selectedIds = rowSelection?.selected;
  const dnd = useRowDnd<unknown>({
    rowDrag,
    rowDrop,
    // The grabbed row's selection when it is in it — painted order, real rows
    // only (an alias is a second drawing) — else the grabbed row alone.
    dragRows: (key) => {
      const carried = selectedIds?.has(key)
        ? model.orderedIds.filter((id) => selectedIds.has(id))
        : [key];
      return carried.flatMap((id) => {
        const node = nodeById.get(id);
        return node && !node.alias ? [{ key: id, row: node.__row }] : [];
      });
    },
    // A drop over a row that takes none goes up to its nearest folder that
    // does. A parent outside the rows (a scoped `rootId`) is the roots'.
    hierarchy: {
      parentOf: (key) => {
        const p = parentOf.get(key);
        return p != null && parentOf.has(p) ? p : null;
      },
      rowOf: (key) => nodeById.get(key)?.__row,
    },
    spring: {
      open: springOpen,
      springable: (key) => {
        const node = nodeById.get(key);
        if (!node || node.expanded) return false;
        return (
          node.children.length > 0 || (lazyChildren?.hasChildren(node) ?? false)
        );
      },
    },
  });
  // The whole-table expand-all, over the rows in scope, reported UP to the
  // DataView host — the toolbar draws it (a control beside filter / sort /
  // view settings) and names no view type. Only when the surface asks for it
  // (`options.expandAll`) and some row in scope has children; `null` otherwise
  // and on unmount, so the control is present exactly while this view nests
  // something to fold. Not while the source holds every node open
  // (`holdOpen`, a live search's hits): there is nothing to fold, and writing
  // the user's map would only move the open set behind what is drawn.
  const wantsExpandAll = !!options.expandAll && !props.holdOpen;
  const expandAllState = useMemo(() => {
    if (!wantsExpandAll) return null;
    const state = flatExpandAll(model.scoped);
    return state.hasExpandable
      ? { allExpanded: state.allExpanded, changes: state.changes }
      : null;
  }, [wantsExpandAll, model.scoped]);
  const reportExpandAll = props.reportExpandAll;
  useEffect(() => {
    reportExpandAll?.(expandAllState);
  }, [reportExpandAll, expandAllState]);
  useEffect(() => () => reportExpandAll?.(null), [reportExpandAll]);

  // Grouped: the ROOTS partition into sections and every descendant follows
  // its root (`useHierarchyTree`), so each line's section is its owner row's.
  const grouped = hierarchy.grouped;
  const sectionOf = useMemo(() => {
    if (!grouped) return null;
    const map = new Map<string, string>();
    for (const [key, rows] of grouped.rowsBySectionKey) {
      for (const row of rows) map.set(row.id, key);
    }
    return map;
  }, [grouped]);

  // Grouped, the lines are drawn section after section (the model's are in
  // rank order), a collapsed section's not at all: the tree's keys follow
  // what is drawn.
  const collapsedForFocus = props.collapsedSections;
  const sectionOrder = grouped?.sections;
  const drawn = useMemo(() => {
    if (!sectionOf || !sectionOrder) return undefined;
    const bySection = new Map<string, string[]>();
    for (const line of model.flat) {
      const section = sectionOf.get(lineOwner(line).id);
      if (section === undefined) continue;
      let keys = bySection.get(section);
      if (!keys) bySection.set(section, (keys = []));
      keys.push(lineKey(line));
    }
    return sectionOrder.flatMap((s) =>
      collapsedForFocus?.has(s.key!) ? [] : (bySection.get(s.key!) ?? []),
    );
  }, [sectionOf, sectionOrder, collapsedForFocus, model.flat]);

  // One DnD context spans every section, so a cross-section drop is refused
  // here: a drop beside another section's root would write a position whose
  // group value the drop cannot change (the row would land back in its own
  // section), and the tree view refuses it too (one context per section).
  const modelOnDragEnd = model.onDragEnd;
  const onDragEnd = useCallback(
    (event: Parameters<typeof modelOnDragEnd>[0]) => {
      if (sectionOf) {
        const dragged = event.active.data.current?.id as string | undefined;
        const target = event.over?.data.current?.targetId as string | undefined;
        if (
          dragged !== undefined &&
          target !== undefined &&
          sectionOf.get(dragged) !== sectionOf.get(target)
        ) {
          return;
        }
      }
      modelOnDragEnd(event);
    },
    [sectionOf, modelOnDragEnd],
  );

  const windowed =
    !grouped && model.flat.length > DATA_TABLE_VIRTUALIZE_THRESHOLD;
  // An outline's top-level rows stand apart as a tree's roots do
  // (`TreeList`'s `gap-tree-root`; a windowed tree's rows sit flush, as here).
  const rootGap = options.presentation === "outline" && !windowed;
  const rowMenu = options.rowMenu;
  // What every row's decoration reads (`useNestedRowDecoration`), as one
  // context value: the hook itself is a module constant, so the table's rows
  // are re-rendered by a change of what they draw, never by this view
  // rendering again. The painted order is read when a row is clicked, not
  // while rendering: a search reorders it on every keystroke.
  const orderedIds = useEventCallback(() => model.orderedIds);
  // Grouped, each section's slice of the one flattened tree (the roots
  // partition, every descendant follows its root).
  const { collapsedSections } = props;
  const groupSlices = grouped
    ? grouped.sections.map((section) => {
        const key = section.key!;
        return {
          section,
          key,
          collapsed: collapsedSections?.has(key) ?? false,
          rows: model.flat.filter(
            (line) => sectionOf!.get(lineOwner(line).id) === key,
          ),
        };
      })
    : null;
  // The first line the table draws: the first row of the first open
  // section, else the first line.
  const firstLine = groupSlices
    ? groupSlices.find((g) => !g.collapsed && g.rows.length > 0)?.rows[0]
    : model.flat[0];
  const firstLineKey = useLatestStore(
    firstLine === undefined ? null : lineKey(firstLine),
  );
  const rowAccent = options.rowAccent;
  const rowContext = useMemo(
    (): NestedRowContextValue => ({
      rowAccent,
      canReorder,
      canCreate,
      dnd,
      rowSelection,
      orderedIds,
      revealed,
      rowMenu,
      rootGap,
      firstLineKey,
    }),
    [
      rowAccent,
      canReorder,
      canCreate,
      dnd,
      rowSelection,
      orderedIds,
      revealed,
      rowMenu,
      rootGap,
      firstLineKey,
    ],
  );

  if (hierarchy.rows.length === 0 && props.emptyState !== undefined) {
    return (
      <DropBackground dnd={dnd} group={null} firstKey={null} lastKey={null}>
        {/* Framed like every other view's empty state: centred. */}
        <Center axis="both" className="py-xl">
          <Text as="div" variant="body" className="text-muted-foreground">
            {props.emptyState}
          </Text>
        </Center>
      </DropBackground>
    );
  }

  // The label's per-row emphasis: the host's `rowTone`, then the surface's
  // own class (which wins), on the first cell — as the tree's label.
  // The props a render calls are read into locals first: `props.x?.(…)` is a
  // method call on `props`, which the compiler can only key on the whole props
  // object — new on every render of the host — so the columns (and every row
  // they reach) would be rebuilt each time.
  const {
    rowTone,
    setSort,
    setSectionCollapsed,
    updateViewOptions,
    setSortDirection,
    hideField,
  } = props;
  const sectionSummary = props.sectionSummary;
  const labelClassName = options.labelClassName;
  const labelClass = (row: unknown) =>
    cn(rowToneClass(rowTone?.(row)), labelClassName?.(row));
  const drawnColumns = phoneMeta ? columnFields.slice(0, 1) : columnFields;
  const columns: ColumnDef<Line>[] = drawnColumns.map((f, i) => ({
    id: f.id,
    header: f.header === false ? "" : (f.header ?? f.label),
    // The first column — the tree's label — takes the spare room past its
    // width, as a tree row's label does: 280px (an outline — a sidebar's tree
    // — the tree's label floor, 10rem), unless its field sets one or the
    // user resized it; the others are as wide as their content.
    width: phoneMeta
      ? "minmax(0, 1fr)"
      : (f.width ??
        (i === 0
          ? options.presentation === "outline"
            ? "minmax(10rem, 1fr)"
            : TITLE_COLUMN_WIDTH
          : undefined)),
    grow: i === 0,
    align: fieldAlign(f, placement),
    // The host's sortable set: a header click sorts every sibling group.
    sortable: props.sortHeader.sortable.has(f.id),
    cell: (line: Line) => {
      if (line.kind !== "node") return null;
      const { node } = line;
      const row = node.__row;
      if (f !== primaryField) {
        const cell = (
          <FieldCell
            field={node.alias ? readOnlyFields.get(f.id)! : f}
            row={row}
            resolveCell={resolveCell}
            resolveEditor={resolveEditor}
          />
        );
        // The edge and every time wear the time ink, as in a list row.
        return wearsTimeInk(
          f,
          slots.edge.includes(f) ? "edge" : "trail",
          placement,
        ) ? (
          <span className="text-list-time-ink">{cell}</span>
        ) : (
          cell
        );
      }
      // The label: the tree row's own — select-then-edit when the field
      // writes back (it is the navigation target, so it has no room for a
      // pencil, and a created row opens straight into it), read-only on an
      // alias — classed by the row's tone and the surface's label class.
      const tone = labelClass(row);
      if (!node.alias && (f.onEdit != null || f.onEditValues != null)) {
        const value = f.value?.(row);
        const read = f.cell
          ? f.cell(row)
          : (resolveCell(f, value ?? null, row) ?? readFallback(f, value));
        const label = (
          <EditableTreeLabel
            row={row}
            field={f}
            read={read}
            className={tone || undefined}
            wrap={phoneMeta !== null}
          />
        );
        return phoneMeta ? (
          <PhoneTitleCell title={label} meta={phoneMeta} row={row} />
        ) : (
          label
        );
      }
      const cell = (
        <FieldCell
          field={node.alias ? readOnlyFields.get(f.id)! : f}
          row={row}
          resolveCell={resolveCell}
          resolveEditor={resolveEditor}
        />
      );
      const title = tone ? <span className={tone}>{cell}</span> : cell;
      return phoneMeta ? (
        <PhoneTitleCell title={title} meta={phoneMeta} row={row} />
      ) : (
        title
      );
    },
  }));

  const tree: DataTableTree<Line> = {
    leading: (line, cell) =>
      line.kind === "node" ? (
        <TreeHead
          line={line}
          pillInRow={options.presentation === "outline"}
          icon={leadingSlot({
            field: leadingField,
            row: line.node.__row,
            resolveCell,
            resolveEditor,
            form: placement.formOf("lead"),
            own: undefined,
          })}
        >
          {cell}
        </TreeHead>
      ) : (
        cell
      ),
    fullSpan: (line) =>
      line.kind === "placeholder" ? (
        <TreeChildPlaceholder
          placeholder={line.placeholder}
          depth={line.depth}
          parentId={line.parent.id}
          guides={options.guides}
        />
      ) : null,
    multiSelectable: !!rowSelection,
    // The first column's label over the rows' labels: a depth-0 row's lead
    // inset and disclosure slot (where the tree's aligned header put it).
    headerLeading: (label) => (
      <Stack
        as="span"
        direction="row"
        align="center"
        gap="none"
        className="gap-tree-row"
        style={{ paddingLeft: treeRowIndentStyle(0).paddingLeft }}
      >
        <span className="size-5" aria-hidden />
        {label}
      </Stack>
    ),
    // The pill steps in with the depth, as a tree row's (`treeRowIndentStyle`).
    pillIndent: (line) => `calc(${line.depth} * var(--tree-pill-indent))`,
  };

  // The trailing cluster: the consumer's item actions, then the tree's own
  // chrome — fold / unfold the subtree, the row menu, add a child — which is
  // the tree row's own cluster (`TreeRowActions`, reading the controls the
  // decoration provides). A reference row has none.
  const nodeOf = (line: Line) =>
    line.kind === "node" && !line.node.alias ? line.node : null;
  const anyChildren = model.flat.some(
    (l) => l.kind === "node" && l.node.children.length > 0,
  );
  const rowActions =
    revealed || canCreate || anyChildren || rowMenu
      ? (line: Line) => {
          const node = nodeOf(line);
          if (!node) return null;
          return (
            <TreeRowActions
              actions={revealed?.({
                row: node.__row,
                hasChildren: node.children.length > 0,
              })}
              menu={
                rowMenu ? (helpers) => rowMenu(helpers, node.__row) : undefined
              }
              childCount={node.children.length}
            />
          );
        }
      : undefined;
  // At rest at the row's end: the surface's `trailing` (a badge, a count —
  // after every column, where a tree row puts it after its chips), then the
  // persistent item actions. Capped, so one row's wide trailing cannot take
  // the label column's room from every row: past the cap it clips.
  const trailing = options.trailing;
  const rowPersistentActions =
    persistent || trailing
      ? (line: Line) => {
          const node = nodeOf(line);
          if (!node) return null;
          return (
            <>
              {trailing && (
                <Clip axis="x" style={TRAILING_CAP}>
                  {trailing(node.__row)}
                </Clip>
              )}
              {persistent?.({
                row: node.__row,
                hasChildren: node.children.length > 0,
              })}
            </>
          );
        }
      : undefined;

  const shared = {
    columns,
    rowKey: lineKey,
    sortState: mapPrimary(props.sortHeader.active),
    onToggleSort: (columnId: string) => setSort(columnId),
    selectedRowId: props.selectedRowId,
    emptyLabel: "No results found",
    rowActions,
    rowPersistentActions,
    stickyHeaderOffset: `var(${DATA_VIEW_HEADER_OFFSET_VAR}, 0px)`,
    // A row's toggle folds the lines it reveals or hides.
    openKeys: model.openKeys,
    ...NESTED_ROW_DECORATION,
    columnHeader: options.columnHeader,
    density: props.density,
    presentation: options.presentation,
    // A phone row has no columns to label (sort is the toolbar's Sort).
    header: phoneMeta ? false : tableHeaderOption(options),
    tree,
    // The user's column widths, frozen columns and column menu, stored on the
    // view instance — none on a phone's one column.
    ...(phoneMeta
      ? undefined
      : columnLayout(
          options,
          columns.map((c) => c.id),
          { updateViewOptions, setSortDirection, hideField },
        )),
    selection: props.selection
      ? {
          actions: props.selection.bulkActions,
          keep: props.selection.keep,
          bar: props.selection.bar,
        }
      : undefined,
  };

  // The tree's chrome under the rows: the root Add.
  // An explicit `null` hides the root Add; only an absent option falls back.
  const addLabel =
    options.rootId === undefined && canCreate && treeArgs.onCreate
      ? options.addLabel !== undefined
        ? options.addLabel
        : "Add"
      : null;

  const renderTable = (activeId: string | null): ReactNode =>
    grouped ? (
      <DataTable
        data={[]}
        groups={groupSlices!.map(
          ({ section, key, collapsed, rows }): DataTableGroup<Line> => ({
            key,
            collapsed,
            focusHeader: headerFocus.focus(key),
            rows,
            header: (
              <DataViewGroupHeader
                section={section}
                open={!collapsed}
                onClick={() => setSectionCollapsed?.(key, !collapsed)}
                summary={sectionSummary?.(section)}
                focusRef={headerFocus.ref(key)}
                // Fold / unfold this group's subtrees (a group holds whole
                // subtrees: every descendant follows its root).
                actionSlot={{
                  action: groupFoldAction(
                    grouped.rowsBySectionKey.get(key)!,
                    props.setExpanded,
                  ),
                }}
              />
            ),
          }),
        )}
        {...shared}
      />
    ) : (
      <DataTable
        data={model.flat}
        // Kept mounted when the window scrolls past them: the drag source
        // (its draggable would unregister and cancel the drop) and the
        // selected row (the focused row is pinned by the window itself).
        keepMountedRowKeys={[activeId, props.selectedRowId].filter(
          (id): id is string => id != null,
        )}
        {...shared}
      />
    );

  return (
    <RankReorderDndContext
      onDragEnd={onDragEnd}
      dragOverlay={model.dragChip}
      // A windowed body mounts rows as it scrolls; re-measure droppables every
      // frame so a freshly mounted row is a valid drop target mid-drag.
      measuringAlways={windowed}
    >
      {(activeId) => (
        <TreeProvider model={model} drawn={drawn}>
          <NestedRowContext value={rowContext}>
            <DropBackground
              dnd={dnd}
              group={null}
              firstKey={null}
              lastKey={null}
            >
              {/* A box-less scope: the phone indent reaches every row. */}
              <span
                className="contents"
                style={phoneMeta ? PHONE_INDENT : undefined}
              >
                {options.presentation === "outline" ? (
                  <FieldPresentationProvider
                    rows={props.rows}
                    fields={termFields}
                    rowsComplete={props.rowsComplete}
                  >
                    {renderTable(activeId)}
                  </FieldPresentationProvider>
                ) : (
                  renderTable(activeId)
                )}
              </span>
            </DropBackground>
          </NestedRowContext>
          {addLabel != null && (
            <div className="part-at-text">
              <TreeRootAdd
                label={addLabel}
                onAdd={() => void model.createAtRoot(null)}
              />
            </div>
          )}
        </TreeProvider>
      )}
    </RankReorderDndContext>
  );
}
