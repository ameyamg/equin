import { useMemo } from "react";
import type {
  LiveCollection,
  LiveOrderBy,
  LiveWhere,
} from "@plugins/network/plugins/live/core";
import {
  useLive,
  type LiveListResult,
} from "@plugins/network/plugins/live/web";
import type { DataViewMembersRead } from "../../core";

/** The members' columns, as an open vocabulary (the codec checks the query). */
type OpenColumns = Record<string, { domain: "text" }>;

/**
 * An open entry's members, read live (`DataViewMembersRead`): a headed fold
 * row's value (the view's where ∧ `by = value`, in the view's order) or a
 * row's own members (the list's `members`) — a window that grows by a page
 * (`loadMore`), never rows the list happened to load. Mount it only while
 * the entry is open (a window read has no skip).
 *
 * The read is the same while its `where` and `orderBy` say the same (a
 * caller builds it afresh each render).
 */
export function useMembersRead<TMember>(
  read: DataViewMembersRead<TMember>,
): LiveListResult<TMember> {
  const key = JSON.stringify([read.where, read.orderBy ?? null]);
  const { columns } = read;
  const query = useMemo(() => {
    const [where, orderBy] = JSON.parse(key) as [
      LiveWhere<OpenColumns>,
      LiveOrderBy<string> | null,
    ];
    // The read's where and order over its open vocabulary (as the facet
    // reads type theirs).
    return {
      where,
      ...(orderBy !== null ? { orderBy } : {}),
      ...(columns !== undefined ? { columns } : {}),
    };
  }, [key, columns]);
  // The collection, erased (as a view's row and section reads erase it).
  const collection = read.collection as unknown as LiveCollection<
    TMember,
    OpenColumns,
    string
  >;
  return useLive(collection, query);
}
