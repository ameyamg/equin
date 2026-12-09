import {
  useCallback,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import type { Contribution } from "@plugins/framework/plugins/web-sdk/core";
import { renderIsolated } from "@plugins/primitives/plugins/slot-render/web";
import type { ResolvedViewInstance } from "@plugins/primitives/plugins/data-view/plugins/view-core/web";
import type {
  DataViewDensity,
  DataViewId,
  DataViewActiveChrome,
  DataViewViewEdits,
  LiveDataSource,
  SubItemsKind,
} from "../../core";
import type { DataViewContribution } from "../slots";
import type {
  ReadyViewModel,
  ViewModel,
} from "../internal/use-data-view-model";
import type {
  DataViewSourceBundle,
  DataViewShellChrome,
} from "../internal/body-types";
import type {
  DataViewSourceContribution,
  DataViewSources,
  DeclaredLiveSource,
} from "../internal/define-data-view-sources";
import {
  SourceViewCounts,
  type CountedView,
  type ReportViewCount,
} from "../internal/view-counts";
import { DataViewShellFrame } from "./data-view";
import { DataViewBody } from "./data-view-body";
import {
  SourcesModel,
  useProvidedViews,
  type SourceContribs,
} from "./data-view-views";

/** The surface chrome (`title` / `actions` / `toolbar`) is the part of
 *  `DataViewProps`' union that shows ONE active instance — a hosted toolbar
 *  excludes `title` / `actions`, and the `sections` chrome is a type error
 *  here: a merged surface mounts one source's data at a time, so it cannot
 *  stack every instance. */
export type DataViewSwitcherProps<THostProps> =
  DataViewSwitcherBaseProps<THostProps> & DataViewActiveChrome;

interface DataViewSwitcherBaseProps<THostProps> {
  storageKey: DataViewId;
  /** The per-consumer source slot minted by `defineDataViewSources`. */
  sources: DataViewSources<THostProps>;
  /** The host surface's own props, threaded verbatim to every source. */
  hostProps: THostProps;
  defaultView?: string;
  /**
   * `false`: open on `defaultView` every time, not on the view picked last on
   * this device (a pick still lasts while mounted, and in the pane URL).
   * Default `true` — view-core's `rememberView`.
   */
  rememberView?: boolean;
  /** The surface's density, forwarded to the shell exactly like `title` /
   *  `actions`. It is a property of the surface, so it applies whichever source
   *  the active view-instance binds to. */
  density?: DataViewDensity;
  /**
   * The source a config row naming none shows (a source contribution's id):
   * a surface that grew from one source into several keeps every view it
   * saved before, and its locked views name no source either. Absent: a row
   * must name its source, or it is skipped.
   */
  defaultSource?: string;
  /** Which switcher form the band shows (`DataViewProps.switcherForm`). */
  switcherForm?: "strip" | "chip" | "none";
  /** The reading column's width (`DataViewProps.measure`), a surface property. */
  measure?: string;
  /** The search placeholder, forwarded like `toolbar`. */
  searchPlaceholder?: string;
  /** The surface's side panel (`DataViewProps.aside`), forwarded like
   *  `toolbar` — a property of the surface, whichever source is active. */
  aside?: ReactNode;
  /** How the surface's view edits behave (`DataViewProps.viewEdits`): under
   *  `{ mode: "draft" }` an edit goes to the view's per-tab working copy. */
  viewEdits?: DataViewViewEdits;
  /**
   * Each view chip shows how many rows its view holds: one live COUNT per
   * view, `scope ∧ its filter` (no search) over the collection its source
   * declared — filtered views included, drafted ones by their working copy.
   * Opt-in: every source must be a live one over a collection declared
   * `count: true` (else it throws), and a source that is not the active one
   * mounts its component once more to count (it never renders rows). No
   * number while a count is not known.
   */
  viewCounts?: boolean;
}

/**
 * Multi-source DataView host: ONE surface (one `storageKey` → one config file →
 * one `EditableViewSwitcher`) whose view-instances each bind to a contributed
 * **source** via the config row's `source` key. The view model resolves every
 * row up front from the contributions' STATIC metadata (`views`); only the ACTIVE instance's source component mounts — its
 * data hooks run, it calls `render(bundle)`, and the bundle feeds the shared
 * `DataViewBody`. Switching sources remounts the body (`key={source.id}`), so
 * per-source subscriptions restart cleanly.
 */
export function DataViewSwitcher<THostProps>(
  props: DataViewSwitcherProps<THostProps>,
): ReactNode {
  // A model held above the surface (`DataViewViews`, a sidebar listing its
  // views outside it) is THE model: the surface builds none of its own, and
  // states nothing the model is built from (the provider states it, once).
  const provided = useProvidedViews(props.storageKey);
  if (provided !== undefined) {
    const { storageKey } = props;
    if (provided.sources !== (props.sources as unknown)) {
      throw new Error(
        `DataViewSwitcher(${storageKey}): the DataViewViews above holds this surface over other sources`,
      );
    }
    for (const key of [
      "defaultView",
      "defaultSource",
      "viewEdits",
      "rememberView",
    ] as const) {
      if (props[key] !== undefined) {
        throw new Error(
          `DataViewSwitcher(${storageKey}): \`${key}\` is the DataViewViews provider's to state — a DataViewViews above holds this surface's views`,
        );
      }
    }
    return (
      <DataViewSwitcherHost
        props={props}
        viewModel={provided.viewModel}
        sourceContribs={
          provided.sourceContribs as SourceContribs<THostProps> | null
        }
      />
    );
  }
  // Until both layouts (view types, sources) are known the shell shows its
  // not-ready placeholder; the model is never built over a stand-in list.
  return (
    <SourcesModel spec={props}>
      {(viewModel, sourceContribs) => (
        <DataViewSwitcherHost
          props={props}
          viewModel={viewModel}
          sourceContribs={sourceContribs}
        />
      )}
    </SourcesModel>
  );
}

/** The switcher's shell, for any model — the not-ready one the layout gate
 *  hands it (no sources yet: `null`, and the shell never calls its body on a
 *  not-ready model) as much as the built one. */
function DataViewSwitcherHost<THostProps>(hostProps: {
  props: DataViewSwitcherProps<THostProps>;
  viewModel: ViewModel;
  sourceContribs: SourceContribs<THostProps> | null;
}): ReactNode {
  const { viewModel, sourceContribs } = hostProps;
  const {
    storageKey,
    sources,
    hostProps: sourceHostProps,
    title,
    actions,
    density,
    toolbar,
    searchPlaceholder,
    aside,
    measure,
    switcherForm,
    viewCounts = false,
  } = hostProps.props;

  // The views' counts, reported by the counting readers below (absent: not
  // known yet).
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(NO_COUNTS);
  const onCount = useCallback<ReportViewCount>((viewId, count) => {
    setCounts((prev) => {
      if (prev.get(viewId) === count) return prev;
      const next = new Map(prev);
      if (count === undefined) next.delete(viewId);
      else next.set(viewId, count);
      return next;
    });
  }, []);

  // One source's component, handed its declared source (a live one) and a
  // `render` that refuses a bundle over another collection.
  const renderSource = (
    contribution: SourceContribs<THostProps>[number],
    view: ReturnType<ReadyViewModel["stateFor"]>,
    render: (bundle: DataViewSourceBundle<unknown>) => ReactNode,
  ): ReactNode =>
    renderIsolated(sources, contribution as unknown as Contribution, {
      hostProps: sourceHostProps,
      view,
      ...(contribution.declared !== null
        ? { source: contribution.declared.source }
        : {}),
      // The host consumes the bundle at `unknown` row space — the same
      // documented cast boundary as field extensions (the contributor keeps
      // full `TRow` typing; the shared body machinery is row-type-erased).
      render: (bundle) => {
        const erased = bundle as unknown as DataViewSourceBundle<unknown>;
        assertBundleOrigin(storageKey, contribution, erased);
        return render(erased);
      },
    } satisfies ComponentProps<
      DataViewSourceContribution<THostProps>["component"]
    >);

  return (
    <DataViewShellFrame
      storageKey={storageKey}
      viewModel={viewModel}
      title={title}
      actions={actions}
      density={density}
      toolbar={toolbar}
      searchPlaceholder={searchPlaceholder}
      aside={aside}
      measure={measure}
      switcherForm={switcherForm}
      {...(viewCounts
        ? { countFor: (viewId: string) => counts.get(viewId) }
        : {})}
      subItems={(instance) =>
        sourceContribs?.find((c) => c.id === instance.instance.source)
          ?.subItems ?? null
      }
    >
      {(activeInstance, chrome, readyModel) => {
        if (sourceContribs === null) {
          throw new Error(
            `DataViewSwitcher(${storageKey}): a body rendered before the source layout was known`,
          );
        }
        // Always found: a row whose `source` matches no contribution never
        // resolves into an instance (`buildInstanceFromRow` fail-softs), so an
        // active instance's source is a live contribution by construction.
        const activeSource = sourceContribs.find(
          (c) => c.id === activeInstance.instance.source,
        );
        if (!activeSource) {
          throw new Error(
            `DataViewSwitcher(${storageKey}): active instance ` +
              `"${activeInstance.instance.id}" resolved with unknown source ` +
              `"${activeInstance.instance.source ?? ""}"`,
          );
        }
        const viewsOf = (sourceId: string): CountedView[] =>
          readyModel.instances
            .filter((r) => r.instance.source === sourceId)
            .map((r) => ({
              id: r.instance.id,
              filter: readyModel.stateFor(r.instance.id).filter,
            }));
        return (
          <>
            {renderSource(
              activeSource,
              readyModel.stateFor(activeInstance.instance.id),
              (bundle) => {
                if (viewCounts && activeSource.declared !== null) {
                  assertCountedScope(
                    storageKey,
                    activeSource.declared.sourceFor(sourceHostProps),
                    bundle,
                  );
                }
                return (
                  <SwitcherSourceBody
                    storageKey={storageKey}
                    viewModel={readyModel}
                    activeInstance={activeInstance}
                    chrome={chrome}
                    sourceId={activeSource.id}
                    subItems={activeSource.subItems}
                    bundle={bundle}
                  />
                );
              },
            )}
            {viewCounts
              ? sourceContribs.map((c) =>
                  // Counted from what the contribution declares — its live
                  // source and scope — never by mounting its component. A
                  // source of rows in memory has no COUNT: its chips draw
                  // no number.
                  c.declared === null ? null : (
                    <DeclaredSourceCounts
                      key={c.id}
                      who={`DataViewSwitcher(${storageKey}) source "${c.id}"`}
                      declared={c.declared}
                      hostProps={sourceHostProps}
                      views={viewsOf(c.id)}
                      onCount={onCount}
                    />
                  ),
                )
              : null}
          </>
        );
      }}
    </DataViewShellFrame>
  );
}

const NO_COUNTS: ReadonlyMap<string, number> = new Map();

/**
 * A source renders what it declared: a live contribution's bundle reads its
 * declared collection (through `source`, or — an exhibit — rows of that
 * collection held in memory), and an in-memory one reads no live source. No
 * flaw: the bundle is built at render by the contributor's own hooks, so
 * which collection it reads is only known when it is handed over.
 */
function assertBundleOrigin(
  storageKey: DataViewId,
  contribution: Pick<DataViewSourceContribution<unknown>, "id" | "declared">,
  bundle: DataViewSourceBundle<unknown>,
): void {
  const origin = bundle as {
    source?: { collection: { key: string } };
    collection?: { key: string };
  };
  const declared = contribution.declared;
  if (declared === null) {
    if (origin.source !== undefined) {
      throw new Error(
        `DataViewSwitcher(${storageKey}): source "${contribution.id}" is declared in memory (\`id\`) but renders the live collection "${origin.source.collection.key}" — declare it with \`source\`, so its id is the collection's`,
      );
    }
    return;
  }
  const read = origin.source?.collection.key ?? origin.collection?.key;
  if (read !== declared.key) {
    throw new Error(
      `DataViewSwitcher(${storageKey}): source "${declared.key}" renders ${read === undefined ? "rows of no collection" : `the collection "${read}"`} — a live source renders the collection it declared (its \`source\`, or that source \`.scoped\`)`,
    );
  }
}

/** One contribution's views, counted over its declared source for these
 *  host props (one source object per host props, so the reads keep their
 *  identity across renders). */
function DeclaredSourceCounts(props: {
  who: string;
  declared: DeclaredLiveSource;
  hostProps: unknown;
  views: readonly CountedView[];
  onCount: ReportViewCount;
}): ReactNode {
  const { who, declared, hostProps, views, onCount } = props;
  const source = useMemo(
    () => declared.sourceFor(hostProps),
    [declared, hostProps],
  );
  return (
    <SourceViewCounts
      who={who}
      source={source}
      views={views}
      onCount={onCount}
    />
  );
}

/**
 * Under `viewCounts`, the active source's component renders the scope its
 * contribution declares (`scope`) — what every view is counted over. No
 * flaw: the scope comes from host props through the component's own hooks
 * at render, so only the rendered bundle can be compared with the declared
 * one; a component narrowing its source without declaring it would count
 * every view over the wrong rows.
 */
function assertCountedScope(
  storageKey: DataViewId,
  counted: LiveDataSource<unknown> | null,
  bundle: DataViewSourceBundle<unknown>,
): void {
  const rendered = (bundle as { source?: LiveDataSource<unknown> }).source;
  if (rendered === undefined) return; // an exhibit's rows in memory
  const spell = (s: LiveDataSource<unknown> | null) =>
    s === null || s.scope.kind === "awaiting"
      ? "not known yet"
      : s.scope.kind === "all"
        ? "all rows"
        : JSON.stringify(s.scope.filter);
  const want = spell(counted);
  const got = spell(rendered);
  if (want === "not known yet" || got === "not known yet") return;
  if (want !== got) {
    throw new Error(
      `DataViewSwitcher(${storageKey}): source "${rendered.collection.key}" renders the scope ${got}, but its views are counted over ${want} — declare the scope on the contribution (\`scope: (hostProps) => where\`)`,
    );
  }
}

/**
 * Bridges one source's bundle into the shared `DataViewBody`. Keyed by the
 * source id so switching sources remounts the body (controllers, toolbar
 * state, subscriptions restart); plain instance switches within one source keep
 * the body mounted, exactly like the single-source path.
 */
function SwitcherSourceBody(props: {
  storageKey: DataViewId;
  viewModel: ReadyViewModel;
  activeInstance: ResolvedViewInstance<DataViewContribution>;
  chrome: DataViewShellChrome;
  sourceId: string;
  subItems: SubItemsKind | undefined;
  bundle: DataViewSourceBundle<unknown>;
}): ReactNode {
  const { storageKey, viewModel, activeInstance, chrome, sourceId, bundle } =
    props;
  // The source's static `subItems` is what its views' settings offered before
  // it mounted: a bundle that attaches rows must have declared it, and one
  // declaring it must attach.
  if ((bundle.attach != null) !== (props.subItems === "attach")) {
    throw new Error(
      `DataViewSwitcher(${storageKey}): source "${sourceId}" ` +
        (bundle.attach != null
          ? `passes \`attach\` but does not declare \`subItems: "attach"\``
          : `declares \`subItems: "attach"\` but passes no \`attach\``),
    );
  }
  return (
    <DataViewBody<unknown>
      key={sourceId}
      {...bundle}
      storageKey={storageKey}
      viewModel={viewModel}
      activeInstance={activeInstance}
      chrome={chrome}
    />
  );
}
