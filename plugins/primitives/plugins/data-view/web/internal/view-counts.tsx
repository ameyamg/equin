import { useLayoutEffect, useMemo, type ReactNode } from "react";
import {
  and,
  canonicalizeFilter,
  filterColumns,
  FilterError,
  type Filter,
  type Filterable,
} from "@plugins/network/plugins/live/plugins/filter/core";
import type {
  LiveColumnsDeclaration,
  LiveCountedCollection,
} from "@plugins/network/plugins/live/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import type { FieldDef, FilterGroup, LiveDataSource } from "../../core";
import type { DataViewRowsCollection } from "../../core";
import { useResolveOperatorSet } from "../filter-slot";
import { listSchema, useDerivedFields } from "./derived-fields";
import {
  namedColumnSets,
  renameColumns,
  resolveLiveFields,
  type LiveFieldPlan,
  type ResolveOperatorSet,
} from "./live-fields";
import { useViewFilter } from "./live-filter";

// Per-view counts (`DataViewSwitcher viewCounts`): one live COUNT per view
// over `scope ∧ the view's lowered filter` — the read a live source's total is
// (`useLiveSource`), asked of every view of a source, not only the active one.

/** One view to count: its id and the filter in effect for it (its working
 *  copy's, under drafts). */
export interface CountedView {
  id: string;
  filter: FilterGroup | null;
}

/** A view's count: the number, or `undefined` while it is not known. */
export type ReportViewCount = (
  viewId: string,
  count: number | undefined,
) => void;

/**
 * Counts every view in `views` over a source contribution's DECLARED live
 * source (scoped by its declared `scope`), never by mounting its component:
 * the collection's own and exposed fields (`useDerivedFields` — a list's
 * `overrides` / `extraFields` live in its bundle, which is not mounted to
 * count), each view's filter lowered as the body lowers it, reported through
 * `onCount`. Draws nothing. The search is not counted: a count is the view's.
 *
 * No number (`undefined`) while the count is not known, and where it cannot
 * be read: the scope is not known yet (`source` `null`), a rule over a field
 * the collection does not declare or the source cannot run (the body shows
 * that view's error when it is opened), a filter naming a contributed column,
 * or a read that failed with nothing seen.
 */
export function SourceViewCounts(props: {
  /** Who is counting, for the error naming a source that cannot be. */
  who: string;
  source: LiveDataSource<unknown> | null;
  views: readonly CountedView[];
  onCount: ReportViewCount;
}): ReactNode {
  const { who, source, views, onCount } = props;
  if (source !== null && source.collection.count === null) {
    throw new Error(
      `${who}: \`viewCounts\` needs a COUNT of "${source.collection.key}" — declare the collection \`count: true\``,
    );
  }
  return source === null ? (
    <Uncounted views={views} onCount={onCount} />
  ) : (
    <CountsOverSchema source={source} views={views} onCount={onCount} />
  );
}

/** A scope not known yet: every view's count is not known. */
function Uncounted(props: {
  views: readonly CountedView[];
  onCount: ReportViewCount;
}): null {
  const { views, onCount } = props;
  useLayoutEffect(() => {
    for (const v of views) onCount(v.id, undefined);
  }, [views, onCount]);
  return null;
}

function CountsOverSchema(props: {
  source: LiveDataSource<unknown>;
  views: readonly CountedView[];
  onCount: ReportViewCount;
}): ReactNode {
  const { source, views, onCount } = props;
  const resolveOperatorSet = useResolveOperatorSet();
  const collection = source.collection as unknown as DataViewRowsCollection;
  const derived = useDerivedFields(collection, true);
  const plan = useMemo(
    () =>
      resolveLiveFields(
        listSchema({
          collection,
          derived: derived.fields,
          fields: undefined,
          overrides: undefined,
          extraFields: undefined,
        }),
        source,
        resolveOperatorSet,
        "fields",
      ),
    [collection, derived, source, resolveOperatorSet],
  );
  return views.map((view) => (
    <ViewCount
      key={view.id}
      viewId={view.id}
      filter={view.filter}
      source={source}
      plan={plan}
      resolveOperatorSet={resolveOperatorSet}
      onCount={onCount}
    />
  ));
}

const NO_FIELDS: FieldDef<unknown>[] = [];

function ViewCount(props: {
  viewId: string;
  filter: FilterGroup | null;
  source: LiveDataSource<unknown>;
  plan: LiveFieldPlan<unknown>;
  resolveOperatorSet: ResolveOperatorSet;
  onCount: ReportViewCount;
}): null {
  const { viewId, filter, source, plan, resolveOperatorSet, onCount } = props;
  const lowered = useViewFilter({
    group: filter,
    fields: plan.filterFields ?? NO_FIELDS,
    resolveOperatorSet,
    filterable: plan.filterable,
  });
  const query = useMemo(
    () =>
      lowered.kind === "ok" ? countQuery(source, plan, lowered.filter) : null,
    [lowered, source, plan],
  );
  const counted = useLive(
    query === null
      ? null
      : (source.collection as unknown as LiveCountedCollection<
          unknown,
          Filterable,
          string
        >),
    query === null
      ? null
      : {
          count: true,
          ...(query.where !== undefined ? { where: query.where } : {}),
          ...(query.columns.length > 0 ? { columns: query.columns } : {}),
        },
  );
  const count = foldResource(counted, {
    ready: (n) => n,
    loading: () => undefined,
    error: (_error, stale) => stale ?? undefined,
  });
  useLayoutEffect(() => {
    onCount(viewId, count);
  }, [onCount, viewId, count]);
  useLayoutEffect(() => () => onCount(viewId, undefined), [onCount, viewId]);
  return null;
}

/**
 * `scope ∧ view` over the collection's columns, canonicalized, with the column
 * sets it names — or `null` when no COUNT can read it (the scope is awaited,
 * the filter is over the language's bounds, or it names a contributed column).
 */
function countQuery(
  source: LiveDataSource<unknown>,
  plan: LiveFieldPlan<unknown>,
  viewFilter: Filter | undefined,
): { where: Filter | undefined; columns: LiveColumnsDeclaration[] } | null {
  if (source.scope.kind === "awaiting") return null;
  const scope = source.scope.kind === "where" ? source.scope.filter : undefined;
  const view =
    viewFilter === undefined
      ? undefined
      : renameColumns(viewFilter, (fieldId) => {
          const column = plan.columnOf.get(fieldId);
          if (column === undefined) {
            throw new Error(
              `data-view: the view filter names field "${fieldId}", which binds no column of "${source.collection.key}"`,
            );
          }
          return column;
        });
  const parts = [scope, view].filter((f): f is Filter => f !== undefined);
  const declared: Filterable = {
    ...(source.collection.filterable as unknown as Filterable),
    ...Object.assign(
      {},
      ...[...plan.handles.values()].map((h) => h.wireFilterable),
    ),
  };
  let where: Filter | undefined;
  try {
    where =
      parts.length === 0
        ? undefined
        : canonicalizeFilter(and(...parts), declared);
  } catch (err) {
    if (!(err instanceof FilterError)) throw err;
    return null;
  }
  const { sets, contributed } = namedColumnSets(
    plan.handles,
    where === undefined ? [] : filterColumns(where),
  );
  return contributed.length > 0 ? null : { where, columns: sets };
}
