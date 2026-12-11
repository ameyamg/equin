import type { Filter } from "@plugins/network/plugins/live/plugins/filter/core";
import type { LiveOrderBy } from "@plugins/network/plugins/live/core";

/**
 * What a DataView over a live source reads, as the server reads it — for an
 * action that must act on exactly what the view shows (a jukebox's Play:
 * every song the view holds, in its order, not just the rows loaded).
 *
 * - `none` — no flat live read (rows in memory, a live tree drawn nested).
 * - `loading` — not known yet (the source's scope, a rule's field still
 *   registering).
 * - `error` — the view cannot be read (a rule it cannot run): the view shows
 *   the same failure.
 * - `ready` — `viewWhere`: what the VIEW narrows its source by (its filter,
 *   or the source's search-everywhere, and the typed search), over the
 *   collection's column names, the source's own scope left out (its owner
 *   states that itself); `undefined` when the view narrows nothing. A
 *   headed fold's clause is no narrowing (a fold row stands for its value's
 *   rows) and is left out too. `orderBy`: the whole order the read asks
 *   (the view's sort, else the collection's default, with a grouping's
 *   column when it leads it), to which the server adds the id tiebreaker.
 */
export type DataViewLiveRead =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "error"; error: Error }
  | {
      kind: "ready";
      viewWhere: Filter | undefined;
      orderBy: LiveOrderBy<string>;
    };
