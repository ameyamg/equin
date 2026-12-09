/** One row of a section, as `useDataViewSections` gives it. */
export interface FeedEntry {
  key: string;
  row: unknown;
}

/** Consecutive entries of one batch. */
export interface FeedBatch {
  /** The batch's own key, unique in its section (a batch split by the sort
   *  is two batches: its first entry's key tells them apart). */
  key: string;
  entries: FeedEntry[];
}

/**
 * Cut a section's entries into batches: a run of consecutive entries with
 * the same `batchOf` is one batch, its entries ordered by `compare` (the
 * request's own image order) when given. A batch the view's sort splits
 * (another row between two of its images) stays two batches, in place —
 * the Feed never reorders the view.
 */
export function batchesOf(
  entries: readonly FeedEntry[],
  batchOf: (row: unknown) => string,
  compare?: (a: unknown, b: unknown) => number,
): FeedBatch[] {
  const batches: FeedBatch[] = [];
  let current: { id: string; batch: FeedBatch } | null = null;
  for (const entry of entries) {
    const id = batchOf(entry.row);
    if (current === null || current.id !== id) {
      current = { id, batch: { key: `${id}:${entry.key}`, entries: [] } };
      batches.push(current.batch);
    }
    current.batch.entries.push({ key: entry.key, row: entry.row });
  }
  if (compare !== undefined) {
    for (const b of batches) b.entries.sort((x, y) => compare(x.row, y.row));
  }
  return batches;
}
