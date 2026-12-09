import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { mailCache } from "@plugins/apps/plugins/mail/plugins/cache/server";
import type { ThreadSummary } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { isSortable } from "../../core";
import { sortingEnabled } from "./deriver";
import { notifySortsQueued } from "./hold";
import { summaryOf, type MoveDeps } from "./move";
import { queueForModel } from "./stage2";
import { _mailMessageSorts } from "./tables";

/** What a "Sort again" reads and calls besides the database (tests pass their own). */
export type ResortThreadDeps = Pick<
  MoveDeps,
  "enabled" | "summary" | "changed" | "queued"
> & {
  /** Stage 1 for a message with no sort yet, then the queue (`queueForModel`). */
  requeue: (
    accountId: string,
    summaries: readonly ThreadSummary[],
  ) => Promise<number>;
};

/**
 * "Sort again": every received message of the thread asked of the model
 * afresh. Each sort is dropped back to `sorting` with nothing decided — no
 * rule's bundle given as decided, no move, no failure — and queued (the
 * drain's `old` lane, kicked); a message with no sort yet goes through stage
 * 1 first (`queueForModel`). Left alone: held new mail (its own lane sorts
 * it within seconds) and a sort given with the mail (`by: given`: a host
 * with no model, the website's demo). The model's answer writes the sort,
 * its fact and links over the old ones, and teaches the sender's memo as any
 * answer does. Answers how many messages were queued.
 */
export async function resortThread(
  threadId: string,
  deps: ResortThreadDeps = {
    enabled: sortingEnabled,
    summary: summaryOf,
    changed: (ids) => mailCache.derivedChanged(ids),
    queued: () => notifySortsQueued("old"),
    requeue: queueForModel,
  },
): Promise<number> {
  if (!deps.enabled())
    throw new HttpError(
      409,
      "Mail sorting is off (Settings → Config → mail-sorting)",
    );
  const { accountId, summary } = await deps.summary(threadId);
  const ids = summary.messages.filter(isSortable).map((m) => m.id as string);
  if (ids.length === 0)
    throw new HttpError(400, "This conversation has no received mail to sort");
  const s = _mailMessageSorts;
  await db
    .update(s)
    .set({
      state: "sorting",
      bundle: null,
      needs: null,
      by: null,
      rule: null,
      sortedAt: null,
      // Queued by `requeue` below, with any message stage 1 leaves.
      queuedAt: null,
      attempts: 0,
      error: null,
      failure: null,
      failedAsk: null,
    })
    .where(
      and(
        eq(s.accountId, accountId),
        inArray(s.messageId, ids),
        ne(s.state, "held"),
        or(isNull(s.by), ne(s.by, "given")),
      ),
    );
  const queued = await deps.requeue(accountId, [summary]);
  deps.changed([threadId]);
  if (queued > 0) deps.queued();
  return queued;
}
