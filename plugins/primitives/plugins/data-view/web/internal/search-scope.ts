import {
  clause,
  or,
  type Filter,
} from "@plugins/network/plugins/live/plugins/filter/core";
import type { LiveSearchEverywhere, SearchScope } from "../../core";

// Where a live source's search runs (`SearchScope`): in the active view (its
// filter and headed fold ANDed with the search), or everywhere the source
// declares (`LiveDataSource.searchEverywhere`) — the view's filter and fold
// dropped. Pure, so the one rule is tested without a read.

/**
 * The "everywhere" a typed search runs over, or `null` when the read is the
 * view's: no search typed (`search` undefined), the source declares no
 * `searchEverywhere`, or the user restricted the search to the view.
 */
export function searchEverywhereInEffect(
  everywhere: LiveSearchEverywhere | null,
  scope: SearchScope,
  search: Filter | undefined,
): LiveSearchEverywhere | null {
  return search !== undefined && scope === "everywhere" ? everywhere : null;
}

/** A headed fold's columns (`FoldByHeadRule`, renamed onto the source's). */
export interface FoldHeadColumns {
  by: string;
  head: string;
}

/** The ANDed parts of a live read's `where`, from its narrowest to its whole. */
export interface LiveWhereParts {
  /** Scope and the view's filter (or the source's everywhere): what a fold's members read under. */
  unfolded: Filter[];
  /** `unfolded` plus the headed fold's clause: the query minus the search (the reset key's). */
  base: Filter[];
  /** `base` plus the search: the read's `where`. */
  parts: Filter[];
  /** The headed fold in effect — `null` while a search is typed (search suspends every fold). */
  fold: FoldHeadColumns | null;
}

/**
 * Assemble a live read's filter parts. Searching everywhere
 * (`everywhere` non-null, see {@link searchEverywhereInEffect}), the view's
 * filter is not applied: `scope ∧ everywhere.where ∧ search`. Otherwise
 * `scope ∧ view ∧ search`. A headed fold's clause is ANDed in only while no
 * search is typed — search suspends every fold, and the read is what says
 * whether its rows are heads (the host draws the fold from it).
 */
export function liveWhereParts(args: {
  scope: Filter | undefined;
  view: Filter | undefined;
  fold: FoldHeadColumns | null;
  search: Filter | undefined;
  everywhere: LiveSearchEverywhere | null;
}): LiveWhereParts {
  const { scope, view, search, everywhere } = args;
  const fold = search === undefined ? args.fold : null;
  const unfolded = [
    scope,
    everywhere === null ? view : (everywhere.where ?? undefined),
  ].filter((f): f is Filter => f !== undefined);
  const base =
    fold === null
      ? unfolded
      : [
          ...unfolded,
          or(clause(fold.by, "isEmpty"), clause(fold.head, "eq", true)),
        ];
  const parts = search === undefined ? base : [...base, search];
  return { unfolded, base, parts, fold };
}
