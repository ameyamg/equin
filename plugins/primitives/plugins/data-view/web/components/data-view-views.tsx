import {
  createContext,
  memo,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { SealContributions } from "@plugins/framework/plugins/web-sdk/core";
import { useSlotOrder } from "@plugins/primitives/plugins/slot-render/web";
import type { PaneViewParam } from "@plugins/primitives/plugins/pane/web";
import type { ViewSourceEntry } from "@plugins/primitives/plugins/data-view/plugins/view-core/core";
import type { DataViewId, DataViewViewEdits } from "../../core";
import { DataViewSlots, type DataViewContribution } from "../slots";
import {
  useDataViewModel,
  type ViewModel,
} from "../internal/use-data-view-model";
import { viewEditsOptions } from "../internal/view-edits-options";
import type {
  DataViewSourceContribution,
  DataViewSources,
} from "../internal/define-data-view-sources";
import { useOrphanViewTypeGuard } from "../internal/use-orphan-view-type-guard";
import {
  bothLayouts,
  pendingLayoutModel,
  slotLayout,
} from "../internal/slot-layout";

/** A multi-source surface's sources, once their layout is known. */
export type SourceContribs<THostProps> = readonly SealContributions<
  DataViewSourceContribution<THostProps>
>[];

/** What builds a multi-source surface's view model — the switcher's own
 *  props for it, or a `DataViewViews` provider's. */
export interface SourcesModelSpec<THostProps> {
  storageKey: DataViewId;
  sources: DataViewSources<THostProps>;
  defaultSource?: string;
  defaultView?: string;
  rememberView?: boolean;
  viewEdits?: DataViewViewEdits;
}

/**
 * The one place a multi-source surface's view model is built: waits for the
 * view types' and the sources' layouts (until both are known the model is
 * not ready — never built over a stand-in empty list), then builds the
 * model over one entry per source. `children` draws whatever holds the
 * model: the switcher's shell, or a `DataViewViews` provider.
 */
export function SourcesModel<THostProps>(props: {
  spec: SourcesModelSpec<THostProps>;
  /** The binding of the active view's address, when the model is built
   *  outside the pane holding it (`DataViewViews`). */
  boundViewParam?: Parameters<typeof useDataViewModel>[6];
  children: (
    viewModel: ViewModel,
    sourceContribs: SourceContribs<THostProps> | null,
  ) => ReactNode;
}): ReactNode {
  // Two layouts decide the model: the view types' (a new view's first type,
  // the type picker, orphan detection) and the sources' — the Source field's
  // order and the default source when none is implicit (the first)
  // (`config/<plugin>/<slotId>.jsonc`, never a number on a source).
  const layout = bothLayouts(
    slotLayout(useSlotOrder(DataViewSlots.View)),
    slotLayout(useSlotOrder(props.spec.sources)),
  );
  if (layout.kind !== "known") {
    return props.children(pendingLayoutModel(layout), null);
  }
  return (
    <SourcesModelWithLayouts
      {...props}
      contributions={layout.items.a}
      sourceContribs={layout.items.b}
    />
  );
}

function SourcesModelWithLayouts<THostProps>(props: {
  spec: SourcesModelSpec<THostProps>;
  boundViewParam?: Parameters<typeof useDataViewModel>[6];
  contributions: readonly SealContributions<DataViewContribution>[];
  sourceContribs: SourceContribs<THostProps>;
  children: (
    viewModel: ViewModel,
    sourceContribs: SourceContribs<THostProps> | null,
  ) => ReactNode;
}): ReactNode {
  const { contributions, sourceContribs, spec } = props;
  const { storageKey, defaultView, defaultSource } = spec;
  assertDistinctSources(storageKey, sourceContribs);
  if (
    defaultSource !== undefined &&
    !sourceContribs.some((c) => c.id === defaultSource)
  ) {
    throw new Error(
      `DataViewSwitcher(${storageKey}): defaultSource "${defaultSource}" is no contributed source`,
    );
  }

  // One `ViewSourceEntry` per contributed source, from static metadata only —
  // no `viewOptions` (code-only options can't exist before the source mounts;
  // the body re-merges the bundle's `viewOptions` under the instance options).
  const onOrphanType = useOrphanViewTypeGuard(contributions);
  const entries = useMemo<ViewSourceEntry<DataViewContribution>[]>(
    () =>
      sourceContribs.map((c) => ({
        id: c.id,
        title: c.title,
        icon: c.icon,
        contributions,
        views: c.views,
        onOrphanType,
        ...(c.id === defaultSource ? { implicit: true as const } : {}),
      })),
    [sourceContribs, contributions, onOrphanType, defaultSource],
  );

  const viewModel = useDataViewModel(
    storageKey,
    entries,
    defaultView,
    undefined,
    viewEditsOptions(spec.viewEdits),
    spec.rememberView,
    props.boundViewParam,
  );
  return props.children(viewModel, sourceContribs);
}

/**
 * One id per source: a live source's id is its collection's key, so two
 * contributions over one collection meet here. No flaw: contributions from
 * different plugins only meet once every one has registered, and the slot
 * keys them by plugin too (`pluginId:id`), so this is the first place both
 * are seen side by side.
 */
function assertDistinctSources<THostProps>(
  storageKey: DataViewId,
  sourceContribs: SourceContribs<THostProps>,
): void {
  const seen = new Map<string, SourceContribs<THostProps>[number]>();
  for (const c of sourceContribs) {
    const prior = seen.get(c.id);
    if (prior === undefined) {
      seen.set(c.id, c);
      continue;
    }
    const by = (x: { _pluginId?: unknown }) =>
      typeof x._pluginId === "string" ? x._pluginId : "(unknown plugin)";
    throw new Error(
      `DataViewSwitcher(${storageKey}): sources "${prior.title}" (${by(prior)}) and "${c.title}" (${by(c)}) share the id "${c.id}"` +
        (c.declared !== null
          ? ` — both read the collection "${c.id}". One collection is one source: another list of the same records is a view with a filter over it, not a second source.`
          : " — a source id names one source."),
    );
  }
}

/** A surface's views held above it (`DataViewViews`). */
interface ProvidedViews {
  sources: DataViewSources<never>;
  viewModel: ViewModel;
  sourceContribs: SourceContribs<never> | null;
}

const ProvidedViewsContext = createContext<ReadonlyMap<string, ProvidedViews>>(
  new Map(),
);

/** The views a `DataViewViews` above holds for `storageKey`, if one does. */
export function useProvidedViews(
  storageKey: DataViewId,
): ProvidedViews | undefined {
  return useContext(ProvidedViewsContext).get(storageKey);
}

/**
 * One multi-source surface's views, built ONCE above the surface, for a list
 * of them that lives outside it — an app shell's sidebar listing the views of
 * the list its index pane draws (Mail). Everything under it reads the same
 * model: the `DataViewSwitcher` of this `storageKey` (which then declares no
 * model props of its own — they are stated here, once) and every
 * `DataViewViewList surface={storageKey}`. Two models of one surface would
 * each keep their own optimistic config copy, rename and toast, so they
 * cannot both be built.
 *
 * The active view is the index pane's `;view.<storageKey>`, handed in as
 * `viewParam` (`indexPane.useIndexViewParam(storageKey)`) — the address the
 * switcher binds inside it.
 *
 * `ready={false}`: the host's views are not known yet (its locked views wait
 * on a read) — the surface shows loading, and an address naming one of them
 * is left alone rather than rewritten to the default view.
 *
 * The model is built BESIDE `children` and reported up (as `RowOrderReader`
 * reports a row order): the states it passes through (layouts loading, not
 * ready, built) are different trees, and `children` — a whole app's shell —
 * must never remount when one gives way to the next.
 */
export function DataViewViews<THostProps>(
  props: SourcesModelSpec<THostProps> & {
    /** The active view's address: the app's index pane's
     *  `;view.<storageKey>`, bound outside it —
     *  `indexPane.useIndexViewParam(storageKey)`. */
    viewParam: PaneViewParam;
    ready?: boolean;
    children: ReactNode;
  },
): ReactNode {
  const {
    children,
    viewParam,
    ready = true,
    storageKey,
    sources,
    defaultSource,
    defaultView,
    rememberView,
    viewEdits,
  } = props;
  const [built, setBuilt] = useState<Built<THostProps>>(() => ({
    viewModel: NOT_READY,
    sourceContribs: null,
  }));
  return (
    <>
      <ViewsBuilder
        viewParam={viewParam}
        ready={ready}
        storageKey={storageKey}
        sources={sources}
        defaultSource={defaultSource}
        defaultView={defaultView}
        rememberView={rememberView}
        viewEdits={viewEdits}
        onBuilt={setBuilt}
      />
      <Provide
        storageKey={storageKey}
        sources={sources}
        viewModel={built.viewModel}
        sourceContribs={built.sourceContribs}
      >
        {children}
      </Provide>
    </>
  );
}

interface Built<THostProps> {
  viewModel: ViewModel;
  sourceContribs: SourceContribs<THostProps> | null;
}

const NOT_READY: ViewModel = { ready: false, failure: null };

/** Builds the model and reports it; draws nothing. Memoized, so the
 *  provider's own state change (the report) does not rebuild it. */
const ViewsBuilder = memo(function ViewsBuilder<THostProps>(
  props: SourcesModelSpec<THostProps> & {
    viewParam: PaneViewParam;
    ready: boolean;
    onBuilt: (built: Built<THostProps>) => void;
  },
): ReactNode {
  const { viewParam, ready, onBuilt, ...spec } = props;
  if (!ready) {
    return (
      <ReportBuilt
        viewModel={NOT_READY}
        sourceContribs={null}
        onBuilt={onBuilt}
      />
    );
  }
  return (
    <SourcesModel spec={spec} boundViewParam={viewParam}>
      {(viewModel, sourceContribs) => (
        <ReportBuilt
          viewModel={viewModel}
          sourceContribs={sourceContribs}
          onBuilt={onBuilt}
        />
      )}
    </SourcesModel>
  );
}) as <THostProps>(
  props: SourcesModelSpec<THostProps> & {
    viewParam: PaneViewParam;
    ready: boolean;
    onBuilt: (built: Built<THostProps>) => void;
  },
) => ReactNode;

function ReportBuilt<THostProps>(
  props: Built<THostProps> & { onBuilt: (built: Built<THostProps>) => void },
): null {
  const { viewModel, sourceContribs, onBuilt } = props;
  // Before paint: the surface never draws a frame with a model older than
  // the one just built.
  useLayoutEffect(() => {
    onBuilt({ viewModel, sourceContribs });
  }, [viewModel, sourceContribs, onBuilt]);
  return null;
}

function Provide<THostProps>(props: {
  storageKey: DataViewId;
  sources: DataViewSources<THostProps>;
  viewModel: ViewModel;
  sourceContribs: SourceContribs<THostProps> | null;
  children: ReactNode;
}): ReactNode {
  const { storageKey, sources, viewModel, sourceContribs, children } = props;
  const parent = useContext(ProvidedViewsContext);
  const value = useMemo(() => {
    const next = new Map(parent);
    // The host-props type is the switcher's to check: it renders the sources
    // with its own `hostProps` (the same erased boundary as `renderIsolated`).
    next.set(storageKey, {
      sources: sources as unknown as DataViewSources<never>,
      viewModel,
      sourceContribs: sourceContribs as SourceContribs<never> | null,
    });
    return next;
  }, [parent, storageKey, sources, viewModel, sourceContribs]);
  return (
    <ProvidedViewsContext.Provider value={value}>
      {children}
    </ProvidedViewsContext.Provider>
  );
}

/**
 * A provided surface's views (`DataViewViews`), read anywhere below it:
 * the model — not ready while its views are not known, failed with Retry
 * when the config could not load. Throws where no provider holds the
 * surface: a list of a surface's views outside it needs the one model.
 */
export function useDataViewViews(storageKey: DataViewId): ViewModel {
  const provided = useProvidedViews(storageKey);
  if (provided === undefined) {
    throw new Error(
      `useDataViewViews(${storageKey}): no DataViewViews above holds this surface's views`,
    );
  }
  return provided.viewModel;
}
