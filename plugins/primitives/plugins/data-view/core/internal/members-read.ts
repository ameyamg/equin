import type { Filter } from "@plugins/network/plugins/live/plugins/filter/core";
import type {
  LiveCollection,
  LiveColumnsDeclaration,
  LiveOrderBy,
  LiveWhere,
} from "@plugins/network/plugins/live/core";

/**
 * The live read of an entry's members — rows of a collection drawn under an
 * open entry of a list, as real entries of it: a headed fold row's value
 * (`DataViewFoldMembersSource`, the view's own collection), or a row's own
 * members (the list's `members` option, any collection). A window, so it
 * grows by a page ("Show more"). Read with data-view web's
 * `useMembersRead`, mounted only while the entry is open. Build a typed one
 * with {@link membersRead}.
 */
export interface DataViewMembersRead<TMember> {
  readonly collection: LiveCollection<TMember, unknown, string>;
  /** The members' filter, over the collection's columns (checked by its
   *  codec when read). */
  readonly where: LiveWhere<unknown> | Filter;
  readonly orderBy?: LiveOrderBy<string>;
  /** The column sets `where` / `orderBy` name (a view's exposures). */
  readonly columns?: readonly LiveColumnsDeclaration[];
}

/**
 * An entry's members read from `collection`: `where` and `orderBy` are
 * checked against the collection's own columns where they are written —
 * `membersRead(mailThreads, { where: { parcel: id } })`.
 */
export function membersRead<TMember, F, S extends string>(
  collection: LiveCollection<TMember, F, S>,
  query: { where: LiveWhere<F>; orderBy?: LiveOrderBy<S> },
): DataViewMembersRead<TMember> {
  return {
    // Erased as a live source's collection is (`LiveDataSource`): the read
    // is typed where it is built, here.
    collection: collection as unknown as LiveCollection<
      TMember,
      unknown,
      string
    >,
    where: query.where as LiveWhere<unknown>,
    ...(query.orderBy !== undefined ? { orderBy: query.orderBy } : {}),
  };
}
