import { createContext, useCallback, useContext } from "react";
import {
  and,
  encodeFilter,
} from "@plugins/network/plugins/live/plugins/filter/core";
import {
  jukeboxSongs,
  PLAYLIST_ORDER_FIELDS,
  type PlaylistGroup,
  type PlaylistQuery,
  type PlaylistScope,
  type SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import type { DataViewLiveRead } from "@plugins/primitives/plugins/data-view/core";
import {
  useDataViewLiveRead,
  type ViewState,
} from "@plugins/primitives/plugins/data-view/web";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";

/** What a song view shows: a scope of the library, and what it is called. */
export interface SongScope {
  readonly scope: PlaylistScope;
  /** "All songs", the tag's or the artist's name — "Playing from …". */
  readonly name: string;
  /** The song view itself — where "Playing from …" leads back to. */
  readonly link: LinkTarget;
  /** Where an artist opens (its own song view) — the panes' link, handed down. */
  readonly artistLink: (artistId: string) => LinkTarget;
  /**
   * What narrows the scope besides the view's own filter: a search's words
   * (the search pane's songs are the scope's that match). Every playlist the
   * view plays is narrowed by it too.
   */
  readonly narrow?: SongsWhere;
}

const SongScopeContext = createContext<SongScope | null>(null);

export const SongScopeProvider = SongScopeContext.Provider;

/** The scope of the song view a row or a group header is drawn in. */
export function useSongScope(): SongScope {
  const scope = useContext(SongScopeContext);
  if (scope === null) {
    throw new Error(
      "useSongScope: a song row action or group header outside a SongView",
    );
  }
  return scope;
}

/** The columns a group of the song view narrows by value. */
const VALUE_GROUPS = ["artist", "genre", "source"] as const;
type ValueGroup = (typeof VALUE_GROUPS)[number];

function isValueGroup(fieldId: string): fieldId is ValueGroup {
  return (VALUE_GROUPS as readonly string[]).includes(fieldId);
}

/**
 * The playlist of what a song view shows: its scope (one group of it, when
 * given), narrowed by the view's filter and search and in the view's whole
 * order — read off the view's own live read, so the queue holds exactly the
 * rows the view stands for, in the order shown. Throws while the view cannot
 * be read (still loading, or a rule it cannot run): the pressed button shows
 * it.
 */
export function viewPlaylistQuery(
  scope: PlaylistScope,
  read: DataViewLiveRead,
  group?: PlaylistGroup,
  narrow?: SongsWhere,
): PlaylistQuery {
  switch (read.kind) {
    case "none":
      throw new Error(
        "viewPlaylistQuery: the song view reads no live source — it cannot say what it shows",
      );
    case "loading":
      throw new Error("The songs are still loading — try again in a moment");
    case "error":
      throw read.error;
    case "ready":
      break;
  }
  const orderBy = read.orderBy.map(([column, direction]) => {
    const field = PLAYLIST_ORDER_FIELDS.find((f) => f === column);
    if (field === undefined) {
      throw new Error(
        `viewPlaylistQuery: the song view orders by "${column}", which a playlist cannot order by`,
      );
    }
    return { field, direction };
  });
  const viewWhere = read.viewWhere as SongsWhere | undefined;
  const narrowed =
    narrow === undefined
      ? viewWhere
      : viewWhere === undefined
        ? narrow
        : and(narrow, viewWhere);
  const where =
    narrowed === undefined
      ? undefined
      : encodeFilter(narrowed, jukeboxSongs.filterable);
  return {
    scope,
    ...(group === undefined ? {} : { group }),
    ...(where === undefined ? {} : { where }),
    orderBy,
  };
}

/** {@link viewPlaylistQuery} for the song view this is drawn in (its title, rows, group headers). */
export function useViewPlaylistQuery(): (
  group?: PlaylistGroup,
) => PlaylistQuery {
  const { scope, narrow } = useSongScope();
  const read = useDataViewLiveRead();
  return useCallback(
    (group) => viewPlaylistQuery(scope, read, group, narrow),
    [scope, read, narrow],
  );
}

/**
 * The playlist group a section of the view stands for — its column value
 * (null for the "None" section), or the saved range of a date section (a
 * year, month, week or day, as this browser's clock cuts it). Null when the
 * view groups by something a playlist cannot narrow by (a relative date
 * bucket such as "Last week").
 */
export function sectionGroup(
  state: ViewState,
  section: { key: string; none: boolean },
): PlaylistGroup | null {
  const by = state.groupBy?.fieldId;
  if (by === undefined) return null;
  if (isValueGroup(by)) {
    return { by, value: section.none ? null : section.key };
  }
  if (by !== "addedAt" || section.none) return null;
  const range = dateRangeOf(section.key);
  return range === null ? null : { by: "addedAt", ...range };
}

/** The group a ROW sits in, by its own value (a row's play plays its group from it). */
export function rowGroup(
  state: ViewState,
  row: Record<ValueGroup, string | null>,
): PlaylistGroup | undefined {
  const by = state.groupBy?.fieldId;
  return by !== undefined && isValueGroup(by)
    ? { by, value: row[by] }
    : undefined;
}

/** A date section's key (`year:2021`, `month:2021-03`, `week:2021-03-01`, `day:2021-03-04`) as a local range. */
function dateRangeOf(key: string): { from: string; to: string } | null {
  const [unit, value] = key.split(":");
  if (value === undefined) return null;
  const [y, m = 1, d = 1] = value.split("-").map(Number) as [
    number,
    number?,
    number?,
  ];
  const from = new Date(y, m - 1, d);
  const to =
    unit === "year"
      ? new Date(y + 1, 0, 1)
      : unit === "month"
        ? new Date(y, m, 1)
        : unit === "week"
          ? new Date(y, m - 1, d + 7)
          : unit === "day"
            ? new Date(y, m - 1, d + 1)
            : null;
  return to === null
    ? null
    : { from: from.toISOString(), to: to.toISOString() };
}
