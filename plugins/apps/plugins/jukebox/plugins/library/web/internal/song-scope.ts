import { createContext, useContext } from "react";
import {
  PLAYLIST_ORDER_FIELDS,
  type PlaylistGroup,
  type PlaylistQuery,
  type PlaylistScope,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import type { ViewState } from "@plugins/primitives/plugins/data-view/web";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";

/** What a song view shows: a scope of the library, and what it is called. */
export interface SongScope {
  readonly scope: PlaylistScope;
  /** "All songs", the tag's or the artist's name — "Playing from …". */
  readonly name: string;
  /** Where an artist opens (its own song view) — the panes' link, handed down. */
  readonly artistLink: (artistId: string) => LinkTarget;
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

/** The view's order as a playlist reads it: its first sort, when the server orders by it. */
export function playlistOrder(state: ViewState): PlaylistQuery["order"] {
  const first = state.sort[0];
  if (first === undefined) return undefined;
  const field = PLAYLIST_ORDER_FIELDS.find((f) => f === first.fieldId);
  return field === undefined
    ? undefined
    : { field, direction: first.direction };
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
