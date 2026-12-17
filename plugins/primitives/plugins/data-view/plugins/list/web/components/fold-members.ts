import { useState } from "react";
import {
  detectDeparture,
  type FoldingRow,
} from "@plugins/primitives/plugins/virtual-rows/plugins/row-fold/core";
import type { DataViewRowEntry } from "@plugins/primitives/plugins/data-view/web";
import type { ListedEntries } from "@plugins/primitives/plugins/data-view/core";

type Entry = DataViewRowEntry<unknown>;

const entryKey = (entry: Entry): string => entry.key;

export interface FoldMembers {
  /** The members to draw: the current ones, plus those still folding away
   *  in their old places. */
  drawn: readonly Entry[];
  /** Whether a drawn member has left the group (it folds away). */
  leaving: (key: string) => boolean;
  /** A leaving member's fold-away has run: stop drawing it. */
  gone: (key: string) => void;
}

/**
 * An OPEN fold row's members as they leave it — a thread marked done, a Done
 * all leaving the pinned ones: each member that leaves stays drawn where it
 * was until its own fold-away has run (`FoldMotion`, a real height tween, so
 * the members below, the rest of the card and the list under it follow).
 *
 * The section's rows fold through `useRowFold`, but a fold row's members are
 * not rows of the section: when the group itself survives the change (a
 * member it keeps, older members joining), the section sees no row leave, so
 * the members it lost must fold here. A departure is read as `useRowFold`
 * reads one (`detectDeparture`): only while `query` (what the rows are a
 * window of) holds, and never for a member the list still draws elsewhere
 * (`listed`: a row of its own, another group's member, an attached row). A
 * group closing keeps its leavers folding inside its own fold-away; one
 * opening starts with none.
 *
 * A leaver is anchored to the row it was drawn after — a member, or another
 * leaver still folding (two quick Dones in a row): it is drawn after it,
 * and re-anchored to that one's own anchor when it is gone.
 */
export function useFoldMembers(
  members: readonly Entry[],
  {
    open,
    query,
    listed,
  }: {
    open: boolean;
    query: string;
    /** What the list draws now: a leaver is drawn only through
     *  `listed.held`. */
    listed: ListedEntries;
  },
): FoldMembers {
  const [seen, setSeen] = useState({ members, query, open });
  const [leavers, setLeavers] = useState<readonly FoldingRow<Entry>[]>([]);
  let nextLeavers = leavers;
  if (seen.members !== members || seen.query !== query || seen.open !== open) {
    setSeen({ members, query, open });
    const present = new Set(members.map(entryKey));
    // A member back (an Undo) is drawn as itself, and folds again if it
    // leaves again.
    const still = leavers.filter((row) => !present.has(row.key));
    const leavingNow = new Set(still.map((row) => row.key));
    const prevDrawn = placeLeavers(seen.members, still);
    const left =
      open && seen.open && seen.query === query
        ? (detectDeparture({
            // Read against what was drawn (leavers still folding included,
            // reported again and skipped below), so a new leaver is
            // anchored to the member it was drawn after.
            prevItems: prevDrawn,
            nextItems: members,
            getKey: entryKey,
          })?.hidden.filter((row) => !leavingNow.has(row.key)) ?? [])
        : [];
    const next = open && !seen.open ? [] : [...still, ...left];
    if (next.length !== leavers.length || left.length > 0) nextLeavers = next;
  }
  // A leaver the list draws again elsewhere (a member that left the group in
  // one commit and turned up as its own row in the next) stops folding here,
  // and one still folding draws only what the list does not draw now
  // (`listed.held`): drawn twice, it was two focus stops of one key
  // (report-1797369717-ocsq8d).
  for (const row of nextLeavers) {
    const item = listed.held(row.item);
    if (item === row.item) continue;
    nextLeavers =
      item === null
        ? withoutLeaver(nextLeavers, row.key)
        : nextLeavers.map((r) => (r.key === row.key ? { ...r, item } : r));
  }
  if (nextLeavers !== leavers) setLeavers(nextLeavers);
  const leavingKeys = new Set(leavers.map((row) => row.key));
  return {
    drawn: placeLeavers(members, leavers),
    leaving: (key) => leavingKeys.has(key),
    gone: (key) => setLeavers((rows) => withoutLeaver(rows, key)),
  };
}

/** `rows` without the leaver `key`; a leaver drawn after it is drawn after
 *  its anchor instead. */
function withoutLeaver(
  rows: readonly FoldingRow<Entry>[],
  key: string,
): readonly FoldingRow<Entry>[] {
  const done = rows.find((row) => row.key === key);
  if (done === undefined) return rows;
  return rows
    .filter((row) => row !== done)
    .map((row) => (row.after === key ? { ...row, after: done.after } : row));
}

/** `members` with each leaver drawn after its anchor (a member or another
 *  leaver), in the order they left; one whose anchor is drawn nowhere is
 *  not drawn (live data removed what it folded from). */
function placeLeavers(
  members: readonly Entry[],
  leavers: readonly FoldingRow<Entry>[],
): readonly Entry[] {
  if (leavers.length === 0) return members;
  const present = new Set(members.map(entryKey));
  const byAnchor = new Map<string | null, Entry[]>();
  for (const row of leavers) {
    if (present.has(row.key)) continue;
    const list = byAnchor.get(row.after) ?? [];
    list.push(row.item);
    byAnchor.set(row.after, list);
  }
  const out: Entry[] = [];
  const emit = (entry: Entry) => {
    out.push(entry);
    for (const next of byAnchor.get(entry.key) ?? []) emit(next);
  };
  for (const entry of byAnchor.get(null) ?? []) emit(entry);
  for (const entry of members) emit(entry);
  return out;
}
