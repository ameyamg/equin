import { and, eq, inArray, isNull, ne, notInArray, or } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { defineWarmup } from "@plugins/infra/plugins/warmup/server";
import type { ThreadSummary } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  _mailThreads,
  loadSummary,
  mailCache,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import { MAIL_BUNDLE_IDS } from "../../core";
import { sortingEnabled } from "./deriver";
import { notifySortsQueued } from "./hold";
import { queueForModel } from "./stage2";
import { _mailMessageSorts } from "./tables";

/** What `resortStale` reads and calls: the switch, the requeue (tests pass their own). */
export type ResortDeps = {
  enabled: () => boolean;
  /** Stage 1 and the model's queue for these cached threads, in one pass; answers how many were queued. */
  requeue: (
    accountId: string,
    summaries: readonly ThreadSummary[],
  ) => Promise<number>;
  /** These threads' rows moved. */
  changed: (threadIds: readonly string[]) => void;
  /** Some messages wait for the model now. */
  queued: () => void;
};

/** Stale sorts re-done per pass (one delete, one summary read, one stage 1 and requeue). */
const RESORT_CHUNK = 200;

/**
 * Re-does every sort whose bundle is gone from `MAIL_BUNDLE_IDS` — it would
 * fold the Inbox into a bundle that no longer exists. Bundle ids are stable,
 * so this finds nothing in the normal course: adding a bundle, rewording the
 * prompt never re-sorts past mail, it applies
 * to the mail sorted from then on (the user's call, 2026-12-02, after a
 * prompt change turned ~900 sorted threads back to "sorting…"). Only the
 * user's own choices are never touched (a move; a past "Always for this
 * sender" rule's sort, `rule = user`).
 *
 * Only mail the cache holds is sorted again — never a backfill: each stale
 * sort is dropped, and its cached thread goes through stage 1 and, for what
 * stage 1 leaves, the model's drain (`queueForModel`: its body is the
 * stored one, else read at speculative priority). A stale sort whose thread
 * is no longer cached is just dropped: when a listing brings the thread
 * back, it is sorted as any mail read for the first time. While a thread
 * waits for the model it reads `sorting` and keeps its own Inbox row (the
 * fold keeps what is sorting), so nothing is hidden on an old answer.
 *
 * Run when sorting is on: once per boot as a warm-up (`resortStaleWarmup`),
 * and when the switch turns on (`watchSortingSettings`).
 */
export async function resortStale(
  deps: ResortDeps = {
    enabled: sortingEnabled,
    requeue: queueForModel,
    changed: (ids) => mailCache.derivedChanged(ids),
    queued: () => notifySortsQueued("old"),
  },
): Promise<number> {
  if (!deps.enabled()) return 0;
  const s = _mailMessageSorts;
  const stale = and(
    eq(s.state, "sorted"),
    inArray(s.by, ["rule", "memo", "model"]),
    // `rule` / `memo`: past sorts only (nothing writes them since
    // 2026-12-15). A user's sort is the user's choice.
    or(isNull(s.rule), ne(s.rule, "user")),
    notInArray(s.bundle, [...MAIL_BUNDLE_IDS]),
  );
  let resorted = 0;
  let queued = false;
  for (;;) {
    const batch = await db
      .select({
        accountId: s.accountId,
        messageId: s.messageId,
        threadId: s.threadId,
      })
      .from(s)
      .where(stale)
      .limit(RESORT_CHUNK);
    if (batch.length === 0) break;
    const byAccount = new Map<string, typeof batch>();
    for (const r of batch) {
      const list = byAccount.get(r.accountId) ?? [];
      list.push(r);
      byAccount.set(r.accountId, list);
    }
    const threads = new Set<string>();
    for (const [accountId, rows] of byAccount) {
      await db.delete(s).where(
        and(
          eq(s.accountId, accountId),
          inArray(
            s.messageId,
            rows.map((r) => r.messageId),
          ),
          stale,
        ),
      );
      const threadIds = [...new Set(rows.map((r) => r.threadId))];
      const cached = await db
        .select({ summary: _mailThreads.summary })
        .from(_mailThreads)
        .where(
          and(
            eq(_mailThreads.accountId, accountId),
            inArray(_mailThreads.threadId, threadIds),
          ),
        );
      // Stage 1 again (a message with no sort), then the model for the
      // rest — the chunk's threads at once, never a thread at a time.
      const summaries = cached.map((c) => loadSummary(c.summary));
      if ((await deps.requeue(accountId, summaries)) > 0) queued = true;
      for (const id of threadIds) threads.add(id);
    }
    resorted += batch.length;
    deps.changed([...threads]);
  }
  if (queued) deps.queued();
  return resorted;
}

/**
 * Queues for the model every `sorting` message stage 1 left unqueued — the
 * ones written before stage 1 queued what it leaves (until then only the
 * enricher queued, for a row on screen, and a row its view dropped first
 * stayed "sorting…" for good). Stage 1 queues them all now, so in the
 * normal course this finds nothing. Answers how many it queued.
 */
export async function queueUnqueued(
  deps: Pick<ResortDeps, "enabled" | "queued"> = {
    enabled: sortingEnabled,
    queued: () => notifySortsQueued("old"),
  },
): Promise<number> {
  if (!deps.enabled()) return 0;
  const s = _mailMessageSorts;
  const rows = await db
    .update(s)
    .set({ queuedAt: new Date() })
    .where(and(eq(s.state, "sorting"), isNull(s.queuedAt)))
    .returning({ messageId: s.messageId });
  if (rows.length > 0) deps.queued();
  return rows.length;
}

/**
 * The boot pass: a sort's bundle can only disappear with a build that
 * removes it — that is, after a restart — so each boot looks once (a
 * select that finds nothing when nothing changed). A warm-up, not
 * `onReady` work: it runs after the tabs' restart replay has settled
 * instead of competing with it, and its re-sorting and Haiku calls are
 * work nobody waits on.
 */
export const resortStaleWarmup = defineWarmup({
  name: "mail-sorting.resort-stale",
  description:
    "Re-sorts the cached mail whose bundle no longer exists, so the Inbox never folds into a bundle that is gone, and queues for the model any mail left sorting but not queued.",
  scope: "worktree",
  run: async () => {
    await resortStale();
    await queueUnqueued();
  },
});
