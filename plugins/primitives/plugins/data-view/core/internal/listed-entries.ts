import type { DataViewRowEntry, DataViewSection } from "./types";

/**
 * What a view lists now, and the one way a fold draws a copy it holds.
 *
 * A fold keeps drawing what left the view while it folds out: a row
 * (`useRowFold`), a section (`GroupedSections`), an open fold row's member
 * (the list's `useFoldMembers`). The copy it holds is a snapshot, nested
 * content included (attached rows, aggregate members, fold members). A key
 * the view lists now must never be drawn by such a copy too: one row in two
 * places is two focus stops of one key (report-1797369717-ocsq8d — a section
 * folding away kept a moved row, a row folding out was listed again a commit
 * later, a group's old row folding out still drew the rows attached beneath
 * it after the group moved under its new representative's key).
 *
 * So every held copy is drawn only through {@link ListedEntries.held} (row
 * folds take it as `unlisted`), re-read on every render, over ONE listing of
 * the live view built from its sections here.
 */
export interface ListedEntries {
  /** Whether the view lists `key` now: as an entry, an attached row, a fold
   *  row's member, or a member of an aggregate entry. */
  has(key: string): boolean;
  /**
   * What of a held entry may still be drawn: `null` when the view lists the
   * entry itself — its key, or any member of it, is listed (it moved: it is
   * not leaving) — else the entry without every attached row the view lists
   * (it moved elsewhere), recursively. The same object back when nothing in
   * it is listed.
   */
  held<TRow>(entry: DataViewRowEntry<TRow>): DataViewRowEntry<TRow> | null;
  /** A held section: its entries through `held`. The same section back when
   *  nothing in it is listed. */
  heldSection<TRow>(section: DataViewSection<TRow>): DataViewSection<TRow>;
}

/**
 * The listing of `sections` — the view as it is now — and of `drawnBeside`:
 * entries the view draws live from a read of their own rather than its
 * sections (an open headed fold's members).
 */
export function listedEntries(
  sections: readonly DataViewSection<unknown>[],
  drawnBeside: readonly DataViewRowEntry<unknown>[] = [],
): ListedEntries {
  const listed = new Set<string>();
  const list = (entries: readonly DataViewRowEntry<unknown>[]): void => {
    for (const entry of entries) {
      listed.add(entry.key);
      for (const key of entry.memberKeys ?? []) listed.add(key);
      if (entry.children) list(entry.children);
    }
  };
  for (const section of sections) list(section.entries);
  list(drawnBeside);

  const standsListed = (entry: DataViewRowEntry<unknown>): boolean =>
    listed.has(entry.key) ||
    (entry.memberKeys?.some((key) => listed.has(key)) ?? false);
  // Same array back when nothing in it is listed.
  const prune = <TRow>(
    entries: readonly DataViewRowEntry<TRow>[],
  ): readonly DataViewRowEntry<TRow>[] => {
    let changed = false;
    const out: DataViewRowEntry<TRow>[] = [];
    for (const entry of entries) {
      const kept = held(entry);
      if (kept !== entry) changed = true;
      if (kept !== null) out.push(kept);
    }
    return changed ? out : entries;
  };
  const held = <TRow>(
    entry: DataViewRowEntry<TRow>,
  ): DataViewRowEntry<TRow> | null => {
    if (standsListed(entry)) return null;
    if (!entry.children) return entry;
    const children = prune(entry.children);
    if (children === entry.children) return entry;
    return { ...entry, children };
  };
  const heldSection = <TRow>(
    section: DataViewSection<TRow>,
  ): DataViewSection<TRow> => {
    const entries = prune(section.entries);
    return entries === section.entries
      ? section
      : { ...section, entries: [...entries] };
  };
  return { has: (key) => listed.has(key), held, heldSection };
}
