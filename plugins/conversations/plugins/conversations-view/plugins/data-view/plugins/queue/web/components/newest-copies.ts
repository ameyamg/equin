/** What the merge reads of a conversation: its id and when its status last
 *  changed (`statusSince`, set on every status change — a close, a resume). */
interface Copy {
  readonly id: string;
  readonly statusSince: Date | null;
}

/**
 * The Queue's two reads of one conversation set, merged to one copy per
 * conversation. The reads are disjoint in the database (`done` or not), but
 * each is its own subscription, so a status change crossing them — a close,
 * or a resume bringing a closed conversation back — reaches them apart, and
 * a page of the ended read released from the screen keeps its rows stale.
 * For that moment a conversation is in both; drawn twice, it was in two
 * sections at once, two focus stops of one key (report-1797369717-ocsq8d).
 * The copy whose status changed last is the conversation; the other is
 * stale. Same arrays back when nothing overlaps.
 */
export function newestCopies<A extends Copy, G extends Copy>(
  active: A[],
  gone: G[],
): { active: A[]; gone: G[] } {
  if (active.length === 0 || gone.length === 0) return { active, gone };
  const goneById = new Map(gone.map((c) => [c.id, c]));
  const staleActive = new Set<string>();
  const staleGone = new Set<string>();
  for (const live of active) {
    const ended = goneById.get(live.id);
    if (ended === undefined) continue;
    // A tie keeps the live copy: drawn there, a conversation still running
    // is never hidden in Done.
    if (since(ended) > since(live)) staleActive.add(live.id);
    else staleGone.add(live.id);
  }
  return {
    active:
      staleActive.size === 0
        ? active
        : active.filter((c) => !staleActive.has(c.id)),
    gone:
      staleGone.size === 0 ? gone : gone.filter((c) => !staleGone.has(c.id)),
  };
}

const since = (c: Copy): number =>
  c.statusSince === null ? -Infinity : c.statusSince.getTime();
