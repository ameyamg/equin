import { useMemo, type ReactNode } from "react";
import type { CollapsibleContentBindProps } from "@plugins/primitives/plugins/collapsible/web";
import {
  CollapsedViewSwitcher,
  EditableViewSwitcher,
  type HostViewSettings,
  ViewList,
} from "@plugins/primitives/plugins/data-view/plugins/view-core/web";
import type { DataViewContribution } from "../slots";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import type { DataViewId } from "../../core";
import type { ReadyViewModel } from "../internal/use-data-view-model";
import { useDataViewControls } from "./controls/controls-context";
import { useDataViewViews } from "./data-view-views";
import { useViewRowCounts } from "../internal/use-view-row-counts";

/** What a view list lists and how — the same wherever it is drawn. */
interface ViewListOptions {
  newLabel?: string;
  onNew?: () => void;
  /**
   * Which views are listed — default every one. A surface drawing some of its
   * views elsewhere (a tree of label views below the list) lists the rest.
   */
  include?: (instance: { id: string; locked: boolean }) => boolean;
  /**
   * The views tucked behind a disclosure the surface draws (a sidebar's
   * "More"). A tucked view is always listed after every other view — only
   * the "+ {newLabel}" row comes after it — and its row is a region of the
   * surface's trigger: `fold(id)` is its content bag (a part of the
   * trigger's `useCollapsible({ parts })`, keyed by the view id), so it
   * folds open and shut with motion in place. The active view is never
   * folded: `fold` is not asked for it, so the surface declares a part for
   * every listed tucked view but the active one.
   */
  tucked?: {
    has: (instance: { id: string; locked: boolean }) => boolean;
    fold: (id: string) => CollapsibleContentBindProps;
  };
}

/** The count after each view's name — `undefined` for a view draws none. */
type CountFor = (id: string) => number | undefined;

/**
 * The surface's views as a vertical list (a sidebar of saved filters): icon,
 * name, count, dirty dot, a ⋯ menu (Rename / Duplicate / Delete — none on the
 * home view), drag to reorder (the home view pinned first), and a trailing
 * "+ {newLabel}" row (none without a `newLabel`: a second list of some views,
 * a sidebar's section).
 *
 * Two places, one list:
 * - **Inside the DataView** (`aside`, `asideEnd`, the band — typically beside
 *   `switcherForm="none"`): reads the controls context; `countFor` defaults
 *   to `useViewRowCounts` (each view's filter over the rows in memory).
 * - **Outside it** (`surface`: an app shell's sidebar beside the pane drawing
 *   the list): reads the views a `DataViewViews` above holds for `surface`.
 *   No rows are in reach there, so the surface says its own counts
 *   (`countFor`, required); loading rows while the views are not known.
 *
 * `onNew` defaults to adding a view of the active view's type (it becomes the
 * active view).
 */
export function DataViewViewList(
  props: ViewListOptions &
    (
      | {
          surface?: undefined;
          /** The surface's own count per view (a mailbox's unread count from
           *  its provider), in place of `useViewRowCounts`. */
          countFor?: CountFor;
        }
      | { surface: DataViewId; countFor: CountFor }
    ),
): ReactNode {
  if (props.surface !== undefined) {
    return <ProvidedViewList {...props} surface={props.surface} />;
  }
  return <ControlsViewList {...props} />;
}

function ControlsViewList(
  props: ViewListOptions & { countFor?: CountFor },
): ReactNode {
  const { viewModel, activeViewId } = useDataViewControls();
  const rowCounts = useViewRowCounts();
  return (
    <ViewListOf
      {...props}
      viewModel={viewModel}
      activeViewId={activeViewId}
      countFor={props.countFor ?? rowCounts}
    />
  );
}

function ProvidedViewList(
  props: ViewListOptions & { surface: DataViewId; countFor: CountFor },
): ReactNode {
  const viewModel = useDataViewViews(props.surface);
  if (!viewModel.ready) return <Loading variant="rows" count={4} />;
  return (
    <ViewListOf
      {...props}
      viewModel={viewModel}
      activeViewId={viewModel.activeId}
    />
  );
}

function ViewListOf(
  props: ViewListOptions & {
    viewModel: ReadyViewModel;
    activeViewId: string;
    countFor: CountFor;
  },
): ReactNode {
  const { newLabel, onNew, include, tucked, viewModel, activeViewId } = props;
  const countFor = props.countFor;
  const instances = useMemo(() => {
    const listed =
      include === undefined
        ? viewModel.instances
        : viewModel.instances.filter((r) => include(meta(r)));
    if (tucked === undefined) return listed;
    return [
      ...listed.filter((r) => !tucked.has(meta(r))),
      ...listed.filter((r) => tucked.has(meta(r))),
    ];
  }, [include, tucked, viewModel.instances]);
  const fold = useMemo(
    () =>
      tucked === undefined
        ? undefined
        : (v: { id: string; locked: boolean }) =>
            v.id !== activeViewId && tucked.has(v) ? tucked.fold(v.id) : null,
    [tucked, activeViewId],
  );
  // The list's positions are among the views it lists, in its own order; the
  // model's are among all of them — a drop lands at the full index of the
  // view it lands on.
  const actions = useMemo(
    () =>
      include === undefined && tucked === undefined
        ? viewModel.actions
        : {
            ...viewModel.actions,
            reorderView: (id: string, toIndex: number) => {
              const at = instances[toIndex]?.instance.id;
              const full =
                at === undefined
                  ? viewModel.instances.length - 1
                  : viewModel.instances.findIndex((r) => r.instance.id === at);
              viewModel.actions.reorderView(id, full);
            },
          },
    [include, tucked, instances, viewModel.actions, viewModel.instances],
  );
  const create =
    onNew ??
    (() => {
      const active = viewModel.instances.find(
        (r) => r.instance.id === activeViewId,
      );
      if (active === undefined) {
        throw new Error(
          `DataViewViewList: the active view "${activeViewId}" is not listed`,
        );
      }
      viewModel.actions.addView(active.instance.type, active.instance.source);
    });
  return (
    <ViewList
      instances={instances}
      activeId={activeViewId}
      onSelect={viewModel.setActiveView}
      actions={actions}
      homeId={viewModel.homeViewId}
      countFor={countFor}
      dirtyFor={viewModel.dirtyFor}
      renaming={{ id: viewModel.renamingId, set: viewModel.setRenamingId }}
      {...(newLabel === undefined
        ? {}
        : { create: { label: newLabel, onCreate: create } })}
      form="nav"
      fold={fold}
    />
  );
}

function meta(r: { instance: { id: string; locked?: boolean } }): {
  id: string;
  locked: boolean;
} {
  return { id: r.instance.id, locked: r.instance.locked === true };
}

/**
 * The active view as one trigger opening every view as a draggable list
 * (`CollapsedViewSwitcher menu="list"`), reading counts and dirty dots from the
 * controls context — so it renders inside the DataView (band, `aside`,
 * `asideEnd`).
 * - `appearance="chip"` (default): icon, name, row count, dirty dot — the
 *   band's switcher for `switcherForm="chip"` on a drafted surface.
 * - `appearance="title"`: the name as a card's heading, dirty dot, chevron —
 *   for an aside whose header names the active view (its own mark and count
 *   beside it).
 */
export function DataViewViewChip(props: {
  appearance?: "chip" | "title";
  /** The surface's own count per view (`DataViewSwitcher viewCounts`), in
   *  place of the in-memory `useViewRowCounts`. */
  countFor?: (viewId: string) => number | undefined;
}): ReactNode {
  const { appearance = "chip" } = props;
  const { viewModel, activeViewId } = useDataViewControls();
  const rowCounts = useViewRowCounts();
  const countFor = props.countFor ?? rowCounts;
  return (
    <CollapsedViewSwitcher
      instances={viewModel.instances}
      activeId={activeViewId}
      onSelect={viewModel.setActiveView}
      actions={viewModel.actions}
      menu="list"
      appearance={appearance}
      countFor={countFor}
      dirtyFor={viewModel.dirtyFor}
      homeId={viewModel.homeViewId}
    />
  );
}

/**
 * The views as the band's strip (`EditableViewSwitcher`) on a drafted surface
 * (`viewEdits`), reading counts, dirty dots and the working copies from the
 * controls context — so it renders inside the band: each chip carries its
 * view's row count (`useViewRowCounts`; none when the rows are not in memory)
 * and dirty dot, and a dirty active view is followed by Save view (Save as
 * new view / Discard changes in its menu; on the home view, Save as new view).
 */
export function DataViewViewStrip(props: {
  hostSettings?: HostViewSettings<DataViewContribution>;
  /** The surface's own count per view (`DataViewSwitcher viewCounts`), in
   *  place of the in-memory `useViewRowCounts`. */
  countFor?: (viewId: string) => number | undefined;
}): ReactNode {
  const { viewModel, activeViewId } = useDataViewControls();
  const rowCounts = useViewRowCounts();
  const countFor = props.countFor ?? rowCounts;
  return (
    <EditableViewSwitcher
      instances={viewModel.instances}
      activeId={activeViewId}
      onSelect={viewModel.setActiveView}
      actions={viewModel.actions}
      hostSettings={props.hostSettings}
      countFor={countFor}
      dirtyFor={viewModel.dirtyFor}
      drafts={viewModel.drafts}
      homeId={viewModel.homeViewId}
    />
  );
}
