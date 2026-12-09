import {
  and,
  filterColumns,
  type Filter,
} from "@plugins/network/plugins/live/plugins/filter/core";
import type {
  LiveCollection,
  LiveWhere,
} from "@plugins/network/plugins/live/core";
import type {
  LiveCustomColumns,
  LiveDataSourceOf,
  LiveFacetColumn,
  LiveSearchableColumn,
  LiveSearchEverywhere,
  LiveSourceScope,
  LiveSurfaceBinding,
  LiveTreeOf,
  LiveTreeSpec,
} from "../../core";

// The constructor of a DataView's live data origin (its types are core's,
// `core/internal/live-data-source.ts`).

/**
 * Declare a live DataView source over a collection's window (a lookup-only or
 * `all` collection has none: a tsc error). `searchable` names the text columns
 * the search box matches; `facets` the text columns whose values the Filter
 * control offers as options, read live (`LiveDataSource.facets`).
 *
 * `surface` is the DataView it is listed on, and how the surface's custom
 * columns reach the collection is stated, never a fallback
 * (`LiveSurfaceBinding`): a collection declared `scopedColumns` takes them as
 * scoped columns of THIS surface (its queries name it); one without says why
 * (`unscoped: { reason }`).
 *
 * `searchEverywhere` says what a search runs over when it does not run in the
 * active view (`LiveSearchEverywhere`): the view's filter and fold are then
 * dropped for `scope ∧ where ∧ search`, unless the user restricts the search
 * to the view (`SearchScope`). Absent, a search always runs in the view.
 *
 * Over a TREE collection (`tree` declared) the source is a tree source: its
 * DataView nests, and takes a `hierarchy` (`DataViewLiveTree`).
 */
export function liveDataSource<
  Row,
  F,
  S extends string,
  // The collection as declared — its literal `scopedColumns` read off it
  // whole (inferring the flag alone would merge it with `LiveCollection`'s
  // own `boolean` and lose the literal).
  C extends { readonly scopedColumns: boolean },
>(
  collection: LiveCollection<Row, F, S> & C,
  opts: {
    searchable: readonly LiveSearchableColumn<F>[];
    facets?: readonly LiveFacetColumn<F>[];
    /** Read in the collection's default order only — why (`LiveDataSource.fixedOrder`). */
    fixedOrder?: { reason: string };
    /**
     * What a search runs over by default: `where` (filterable columns, ANDed
     * with the source's scope) and the words the scope control names it by.
     */
    searchEverywhere?: { where?: LiveWhere<F>; label: string };
  } & LiveSurfaceBinding<C["scopedColumns"]>,
): LiveDataSourceOf<Row, F, LiveTreeOf<C>> {
  type T = LiveTreeOf<C>;
  const surface = opts.surface;
  // Read once, off the declaration: tsc carries it as `T`.
  const tree = collection.tree as T & (LiveTreeSpec | null);
  // tsc already binds the two; this catches a widened or cast declaration at
  // module load, where it is declared.
  const customColumns: LiveCustomColumns = collection.scopedColumns
    ? { kind: "scoped", scope: surface }
    : { kind: "unscoped", reason: opts.unscoped?.reason ?? "" };
  if (customColumns.kind === "scoped" && opts.unscoped !== undefined) {
    throw new Error(
      `liveDataSource("${collection.key}"): the collection takes scoped columns — its surface's custom columns sort and filter it; \`unscoped\` says the opposite.`,
    );
  }
  if (
    customColumns.kind === "unscoped" &&
    customColumns.reason.trim().length === 0
  ) {
    throw new Error(
      `liveDataSource("${collection.key}"): the collection takes no scoped columns, so "${surface}"'s custom columns cannot sort or filter it — say why (\`unscoped: { reason }\`), or declare the collection \`scopedColumns: true\`.`,
    );
  }
  const filterable = collection.filterable as Record<
    string,
    { domain: string } | undefined
  >;
  const facets = opts.facets ?? [];
  // tsc already narrows both lists to text columns; this catches an erased
  // (cast) declaration at module load, where it is declared.
  for (const [role, columns] of [
    ["searchable", opts.searchable],
    ["facet", facets],
  ] as const) {
    for (const column of columns) {
      if (filterable[column]?.domain !== "text") {
        throw new Error(
          `liveDataSource("${collection.key}"): ${role} column "${column}" must be a declared text column.`,
        );
      }
    }
  }
  if (new Set(facets).size !== facets.length) {
    throw new Error(
      `liveDataSource("${collection.key}"): a facet column is listed twice (${facets.join(", ")}).`,
    );
  }
  const codec = collection.window.window;
  // Canonicalized once, like a scope: the codec validates its columns.
  const everywhere = opts.searchEverywhere;
  if (everywhere !== undefined && everywhere.label.trim().length === 0) {
    throw new Error(
      `liveDataSource("${collection.key}"): searchEverywhere needs a label — the scope control names it.`,
    );
  }
  // A tree's hits keep a hit by its drawn root's scope and filter, in
  // memory: a search that drops the view's filter has no such test yet.
  if (everywhere !== undefined && tree !== null) {
    throw new Error(
      `liveDataSource("${collection.key}"): searchEverywhere is for a flat collection — a tree source searches in its view.`,
    );
  }
  const searchEverywhere: LiveSearchEverywhere | null =
    everywhere === undefined
      ? null
      : {
          where:
            everywhere.where === undefined
              ? null
              : (codec.decode(codec.encode({ where: everywhere.where }))
                  .where ?? null),
          label: everywhere.label,
        };
  const erased = collection as unknown as LiveCollection<Row, unknown, string>;
  const make = (scope: Filter | undefined): LiveDataSourceOf<Row, F, T> => ({
    kind: "live",
    collection: erased,
    tree,
    searchable: opts.searchable,
    facets,
    surface,
    customColumns,
    fixedOrder: opts.fixedOrder?.reason ?? null,
    searchEverywhere,
    scope:
      scope === undefined ? { kind: "all" } : { kind: "where", filter: scope },
    scoped: ({ where }) => {
      // The codec validates the columns and canonicalizes; its strict decode
      // hands the canonical tree back.
      const added = codec.decode(codec.encode({ where })).where;
      const parts = [scope, added].filter((f): f is Filter => f !== undefined);
      return make(
        parts.length === 0
          ? undefined
          : codec.decode(codec.encode({ where: and(...parts) as LiveWhere<F> }))
              .where,
      );
    },
    awaitingScope: (columns) => {
      for (const column of columns) {
        if (filterable[column] === undefined) {
          throw new Error(
            `liveDataSource("${collection.key}").awaitingScope: "${column}" is not a filterable column — a scope constrains filterable columns only.`,
          );
        }
      }
      const awaiting: LiveSourceScope = {
        kind: "awaiting",
        columns: [
          ...columns,
          ...(scope === undefined ? [] : filterColumns(scope)),
        ],
      };
      return {
        kind: "live",
        collection: erased,
        tree,
        searchable: opts.searchable,
        facets,
        surface,
        customColumns,
        fixedOrder: opts.fixedOrder?.reason ?? null,
        searchEverywhere,
        scope: awaiting,
      };
    },
  });
  return make(undefined);
}
