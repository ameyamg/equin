import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@plugins/database/server";
import { nullable } from "@plugins/database/plugins/sql-projection/server";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import {
  _mailAccounts,
  _mailThreadBodies,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import type {
  MessageContent,
  ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  factNeedsUntil,
  isSortable,
  MAIL_BUNDLE_IDS,
  MailFactTimeError,
  storedFactOf,
  type MailBundleId,
  type MailSortBy,
  type MailFact,
  type MailFactLink,
  type MailJourney,
  type MailSortingStatus,
} from "../../core";
import { sortNew, sortingEnabled } from "./deriver";
import { applyInvites, dropInvites } from "./invite-facts";
import {
  modelMessage,
  MODEL_BATCH_MAX,
  type MessageLink,
  type ModelMessage,
  type ModelSort,
} from "./model-input";
import { _mailMessageSorts, _mailSenderMemo } from "./tables";
import { scheduleNeedsUntil } from "./move";

// Stage 2's store half (Mail v2 design §1, "Stage 2"): which messages wait
// for the model, what its answer writes (the sort, the sender memo), and how
// a failure is kept. The model call itself runs in the machine half's job
// (`mail-sorting.model`), the only place `heldAtClaudeLimit` can wait out a
// usage limit.

/**
 * Unusable answers (outside the schema, or none for a message) before a
 * message is `failed`. Only answers it had alone count to the bound: a whole
 * batch's unusable answer names no culprit, so each of its messages is then
 * tried alone (`nextBatch`), and one bad message never fails seven others.
 */
export const OUTPUT_FAILURES_MAX = 2;
/** Failed calls (Claude Code erring, timing out) before a message is `failed`. */
export const CALL_FAILURES_MAX = 3;

/**
 * Stage 2 got these threads in full (their bodies are in the cache's
 * store): every sortable message still `sorting` is queued for the model. A
 * message with no sort row yet (read before sorting was on, or before its
 * summary carried headers) gets its stage 1 first, from its summary — it may
 * settle it. Answers how many were queued.
 *
 * Takes many threads so a caller with many (`resortStale`: every cached
 * thread after a prompt change, 834 on main) makes one stage 1 and one
 * update, never ~8 queries per thread (6,700 sequential queries, 4.1 s of
 * main's backend after the 2026-12-02 22:13 UTC boot).
 */
export async function queueForModel(
  accountId: string,
  summaries: readonly ThreadSummary[],
): Promise<number> {
  if (!sortingEnabled()) return 0;
  await sortNew(accountId, summaries, { arrived: new Set() });
  const ids = summaries.flatMap((s) =>
    s.messages.filter(isSortable).map((m) => m.id as string),
  );
  if (ids.length === 0) return 0;
  const queued = await db
    .update(_mailMessageSorts)
    .set({ queuedAt: new Date() })
    .where(
      and(
        eq(_mailMessageSorts.accountId, accountId),
        inArray(_mailMessageSorts.messageId, ids),
        eq(_mailMessageSorts.state, "sorting"),
        isNull(_mailMessageSorts.queuedAt),
      ),
    )
    .returning({ messageId: _mailMessageSorts.messageId });
  return queued.length;
}

/**
 * The model's two lanes, disjoint by state: `new` — mail still `held`
 * (design §2), sorted in the sync tier by `mail-sorting.model-new`, never
 * behind old mail; `old` — every queued `sorting` message (a hold that ran
 * out, a failure re-queued, old mail), drained in settled batches by
 * `mail-sorting.model`. A message whose hold runs out mid-call may be taken
 * by the drain too: the first answer written sorts it, the second matches
 * no unsorted row.
 */
export type ModelLane = "new" | "old";

/** States the model may still answer for: `held` (new mail inside its hold), `sorting`. */
const UNSORTED_STATES = ["held", "sorting"] as const;

/** The rows a lane takes: queued, not sorted yet, its kind of mail. */
function laneWhere(lane: ModelLane) {
  const s = _mailMessageSorts;
  return and(
    eq(s.state, lane === "new" ? "held" : "sorting"),
    isNotNull(s.queuedAt),
  );
}

/** A message waiting for the model. */
export type QueuedSort = {
  accountId: string;
  messageId: string;
  threadId: string;
  /** A rule already decided its bundle (a built-in rule expecting a fact): only needs and the fact are asked. */
  bundleDecided: MailBundleId | null;
  senderKey: string | null;
  by: MailSortBy | null;
  attempts: number;
};

/**
 * The next messages for one call — readable ones first, then the longest
 * waiting (below) — at most {@link MODEL_BATCH_MAX}, of the account Mail serves (its one
 * `mail_accounts` row). Another account's queued messages wait for it: Mail
 * reads only the account it serves, and its threads would read as gone.
 *
 * A message that already failed a call (attempts > 0) goes alone: whatever
 * made the call fail is then its own, never a batch-mate's, and a batch of
 * fresh messages never carries one.
 *
 * A message whose content is stored (`readableNow`) goes before one whose
 * thread must be read from the provider again: that read waits for the
 * provider's idle quota (old mail's reads are speculative, Gmail admits ≤ 6
 * a minute), so a batch of them can hold the drain for minutes — and every
 * readable message queued behind them waited too. On main (2026-12-02) a
 * re-sort of 1,012 messages drained its first 451 in 8 minutes, then wrote
 * nothing for 15 while 322 of the queued threads had their bodies stored.
 * So a readable head takes only readable batch-mates: a batch never waits
 * on a read while one with nothing to read could go.
 */
export async function nextBatch(lane: ModelLane): Promise<QueuedSort[]> {
  const s = _mailMessageSorts;
  const order = [
    sql`${readableNow()} desc`,
    asc(s.queuedAt),
    asc(s.messageId),
  ] as const;
  const [found] = await db
    .select({ row: s, readable: sql`${readableNow()}`.mapWith(Boolean) })
    .from(s)
    .where(
      and(
        laneWhere(lane),
        inArray(
          s.accountId,
          db.select({ id: _mailAccounts.id }).from(_mailAccounts),
        ),
      ),
    )
    .orderBy(...order)
    .limit(1);
  if (!found) return [];
  const head = found.row;
  const rows =
    head.attempts > 0
      ? [head]
      : await db
          .select()
          .from(s)
          .where(
            and(
              eq(s.accountId, head.accountId),
              laneWhere(lane),
              eq(s.attempts, 0),
              found.readable ? readableNow() : undefined,
            ),
          )
          .orderBy(...order)
          .limit(MODEL_BATCH_MAX);
  return rows.map((r) => ({
    accountId: r.accountId,
    messageId: r.messageId,
    threadId: r.threadId,
    bundleDecided:
      r.by === "rule" && r.bundle !== null ? (r.bundle as MailBundleId) : null,
    senderKey: r.senderKey,
    by: r.by,
    attempts: r.attempts,
  }));
}

/** The account's own address (whether a message was sent to the user or cc'd). */
export async function accountAddress(
  accountId: string,
): Promise<string | null> {
  const [r] = await db
    .select({ address: _mailAccounts.address })
    .from(_mailAccounts)
    .where(eq(_mailAccounts.id, accountId));
  return r?.address ?? null;
}

/** One queued message ready for the call: what the model reads, and its links by number. */
export type BatchItem = {
  sort: QueuedSort;
  message: ModelMessage;
  links: MessageLink[];
  /** The message's own date: what a code's validity counts from. */
  sentAt: Date;
};

/** The batch as the model reads it (`m1`…), from each message's content and summary facts. */
export function batchItems(
  batch: readonly {
    sort: QueuedSort;
    content: MessageContent;
    summary: ThreadSummary;
  }[],
  ctx: { me: string; zone: string },
): BatchItem[] {
  return batch.map((b, i) => {
    const facts = b.summary.messages.find((m) => m.id === b.content.id);
    if (facts === undefined)
      throw new Error(
        `mail sorting: message ${b.content.id} is not in its thread's summary`,
      );
    const { message, links } = modelMessage(`m${i + 1}`, b.content, facts, {
      ...ctx,
      bundleDecided: b.sort.bundleDecided,
    });
    return { sort: b.sort, message, links, sentAt: b.content.date };
  });
}

/** What one answer writes for its message, or why it is unusable. */
export type SortOutcome =
  | {
      ok: true;
      bundle: MailBundleId;
      needs: boolean;
      fact: MailFact | null;
      links: MailFactLink[];
      needsUntil: Date | null;
      journey: MailJourney | null;
    }
  | { ok: false; error: string };

/**
 * One model answer as the sort it writes: a rule's bundle kept over the
 * model's, the fact's clock faces turned into instants (in `zone` when the
 * mail named none), each link taken from the message's own list by its
 * number. A fact whose time is no real instant is unusable (the message is
 * tried again, then `failed`), never stored half-right.
 */
export function outcomeOf(
  item: BatchItem,
  answer: ModelSort | undefined,
  zone: string,
): SortOutcome {
  if (answer === undefined)
    return { ok: false, error: "the model gave no answer for this message" };
  let fact: MailFact | null = null;
  if (answer.fact !== null) {
    try {
      fact = storedFactOf(answer.fact, zone, item.sentAt);
    } catch (err) {
      if (err instanceof MailFactTimeError)
        return { ok: false, error: `unusable time: ${err.message}` };
      throw err;
    }
  }
  const links: MailFactLink[] = [];
  for (const l of answer.links) {
    const link = item.links[l.n - 1];
    if (link !== undefined && !links.some((x) => x.url === link.url))
      links.push({ action: l.action, url: link.url });
  }
  // A code with an expiry needs the user until it expires, whatever the
  // model said: it cannot tell whether a code is "in use right now" (it
  // answered false for 2 of 5 identical Binance codes, 2026-12-02), and the
  // expiry already ends the need on time.
  const until = fact === null ? null : factNeedsUntil(fact);
  const needs = answer.needs || until !== null;
  return {
    ok: true,
    bundle: item.sort.bundleDecided ?? answer.bundle,
    needs,
    fact,
    links,
    needsUntil: needs ? until : null,
    journey: answer.journey,
  };
}

/**
 * Writes each message's outcome: a usable one sorts it (`by: model`, or
 * `rule` when a rule chose its bundle) and teaches its sender's memo; an
 * unusable one counts an attempt, `failed` past {@link OUTPUT_FAILURES_MAX}
 * under `ask` (what the model was asked, `askFingerprint`). Answers the
 * threads whose rows moved.
 */
export async function writeOutcomes(
  items: readonly { item: BatchItem; outcome: SortOutcome }[],
  model: string,
  ask: string,
): Promise<string[]> {
  const now = new Date();
  const threads = new Set<string>();
  await db.transaction(async (tx) => {
    for (const { item, outcome } of items) {
      const s = item.sort;
      const where = and(
        eq(_mailMessageSorts.accountId, s.accountId),
        eq(_mailMessageSorts.messageId, s.messageId),
        inArray(_mailMessageSorts.state, [...UNSORTED_STATES]),
      );
      if (!outcome.ok) {
        const attempts = s.attempts + 1;
        await tx
          .update(_mailMessageSorts)
          .set({
            attempts,
            error: outcome.error,
            ...(attempts >= OUTPUT_FAILURES_MAX
              ? {
                  state: "failed" as const,
                  failure: "output" as const,
                  failedAsk: ask,
                }
              : {}),
          })
          .where(where);
        threads.add(s.threadId);
        continue;
      }
      const byRule = s.bundleDecided !== null;
      const written = await tx
        .update(_mailMessageSorts)
        .set({
          state: "sorted",
          bundle: outcome.bundle,
          needs: outcome.needs,
          by: byRule ? "rule" : "model",
          model,
          kind: outcome.fact?.kind ?? null,
          fact: outcome.fact,
          // The model's fact; a calendar invite is put back over it below.
          factBy: null,
          links: outcome.links,
          needsUntil: outcome.needsUntil,
          journey: outcome.journey,
          sortedAt: now,
          error: null,
          failure: null,
          failedAsk: null,
        })
        .where(where)
        .returning({ messageId: _mailMessageSorts.messageId });
      threads.add(s.threadId);
      // A code needs the user until it expires: its thread is re-filed then.
      if (
        written.length > 0 &&
        outcome.needsUntil !== null &&
        outcome.needsUntil > now
      )
        await scheduleNeedsUntil(outcome.needsUntil, [s.threadId], tx);
      // The memo learns from the model's own choices only (a rule's bundle
      // teaches nothing new), once per message.
      if (written.length === 0 || s.senderKey === null) continue;
      const needs = outcome.needs;
      const hasFact = outcome.fact !== null;
      const m = _mailSenderMemo;
      // A memo naming a bundle that is gone starts over from this sort.
      const current = sql`(${m.bundle} is null or ${inArray(m.bundle, [...MAIL_BUNDLE_IDS])})`;
      await tx
        .insert(m)
        .values({
          accountId: s.accountId,
          senderKey: s.senderKey,
          bundle: byRule ? null : outcome.bundle,
          agreeCount: byRule ? 0 : 1,
          everNeeds: needs,
          everFact: hasFact,
        })
        .onConflictDoUpdate({
          target: [m.accountId, m.senderKey],
          set: byRule
            ? {
                bundle: sql`case when ${current} then ${m.bundle} else null end`,
                agreeCount: sql`case when ${current} then ${m.agreeCount} else 0 end`,
                everNeeds: sql`(${current} and ${m.everNeeds}) or ${needs}`,
                everFact: sql`(${current} and ${m.everFact}) or ${hasFact}`,
              }
            : {
                // Agreeing with the memo's bundle adds one; disagreeing
                // starts over from this sort.
                agreeCount: sql`case when ${current} and ${m.bundle} = ${outcome.bundle} then ${m.agreeCount} + 1 else 1 end`,
                bundle: outcome.bundle,
                everNeeds: sql`(${current} and ${m.everNeeds}) or ${needs}`,
                everFact: sql`(${current} and ${m.everFact}) or ${hasFact}`,
              },
        });
    }
    // A message carrying a calendar invite keeps the invite's event over
    // the model's guess (`applyInvites`).
    const byAccount = new Map<string, string[]>();
    for (const { item } of items)
      byAccount.set(item.sort.accountId, [
        ...(byAccount.get(item.sort.accountId) ?? []),
        item.sort.messageId,
      ]);
    for (const [accountId, ids] of byAccount)
      for (const t of await applyInvites(tx, accountId, ids)) threads.add(t);
  });
  return [...threads];
}

/**
 * A call failed for the whole batch (Claude Code erred or timed out, or
 * answered outside the schema): each message counts an attempt (so it is
 * tried alone next, `nextBatch`), `failed` once it reached its bound — an
 * unusable answer only when the message was alone in the call. Answers the
 * threads of messages now failed.
 */
export async function recordBatchFailure(
  batch: readonly QueuedSort[],
  error: string,
  kind: "output" | "call",
  ask: string,
): Promise<string[]> {
  const max = kind === "output" ? OUTPUT_FAILURES_MAX : CALL_FAILURES_MAX;
  const blamed = kind === "call" || batch.length === 1;
  const failed: string[] = [];
  for (const s of batch) {
    const attempts = s.attempts + 1;
    const fail = blamed && attempts >= max;
    await db
      .update(_mailMessageSorts)
      .set({
        attempts,
        error,
        ...(fail
          ? { state: "failed" as const, failure: kind, failedAsk: ask }
          : {}),
      })
      .where(
        and(
          eq(_mailMessageSorts.accountId, s.accountId),
          eq(_mailMessageSorts.messageId, s.messageId),
          inArray(_mailMessageSorts.state, [...UNSORTED_STATES]),
        ),
      );
    if (fail) failed.push(s.threadId);
  }
  return failed;
}

/** The thread is gone from the mailbox: its sorts go too (nothing will show them). */
export async function dropThread(
  accountId: string,
  threadId: string,
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const gone = await tx
      .delete(_mailMessageSorts)
      .where(
        and(
          eq(_mailMessageSorts.accountId, accountId),
          eq(_mailMessageSorts.threadId, threadId),
        ),
      )
      .returning({ messageId: _mailMessageSorts.messageId });
    // Its invites go too; the rest of each event is weighed again.
    return dropInvites(
      tx,
      accountId,
      gone.map((g) => g.messageId),
    );
  });
}

/**
 * Which `failed` messages are worth asking again (design §1, "Claude
 * unavailable"; the schedule is in this plugin's CLAUDE.md):
 * - `ask` — every one that failed under another fingerprint than this one
 *   (`askFingerprint`): the prompt, the schema or the model changed since,
 *   so the same message may now get a usable answer. One that failed under
 *   this very ask stays failed: asking the same thing again would fail the
 *   same way (an unusable answer is the model's reply to that input, not
 *   bad luck).
 * - `calls` — also every one a failing CALL made `failed` (Claude Code
 *   erred, timed out): nothing in the message caused it, so it is worth a
 *   try once Claude Code can run again, and once a day.
 */
export type FailedRequeue = { ask: string; calls: boolean };

/**
 * Puts `failed` messages back in the queue, attempts reset (`FailedRequeue`
 * says which). Answers their threads (their rows read "sorting…" again).
 */
export async function requeueFailed(scope: FailedRequeue): Promise<string[]> {
  const s = _mailMessageSorts;
  const stale = or(isNull(s.failedAsk), sql`${s.failedAsk} <> ${scope.ask}`);
  const rows = await db
    .update(s)
    .set({
      state: "sorting",
      attempts: 0,
      error: null,
      failure: null,
      failedAsk: null,
      queuedAt: new Date(),
    })
    .where(
      and(
        eq(s.state, "failed"),
        scope.calls ? or(stale, eq(s.failure, "call")) : stale,
      ),
    )
    .returning({ threadId: s.threadId });
  return [...new Set(rows.map((r) => r.threadId))];
}

/**
 * Whether a queued sort's message is in its thread's stored content — read
 * without a provider call (`mailCache.threadContent` answers from the store
 * while it holds exactly the summary's messages; one holding the message but
 * stale for a reply is still read again, so this is an order, not a promise).
 */
function readableNow() {
  const s = _mailMessageSorts;
  const b = _mailThreadBodies;
  return sql`exists (select 1 from ${b} where ${b.accountId} = ${s.accountId} and ${b.threadId} = ${s.threadId} and ${s.messageId} = any(${b.messageIds}))`;
}

/** Whether any message waits for the model in `lane`. */
export async function anyQueued(lane: ModelLane): Promise<boolean> {
  const [r] = await db
    .select({ one: sql`1` })
    .from(_mailMessageSorts)
    .where(laneWhere(lane))
    .limit(1);
  return r !== undefined;
}

/** The health row's numbers (the caller adds whether Claude Code can run). */
export async function sortingCounts(): Promise<
  Omit<
    Extract<MailSortingStatus, { kind: "on" }>,
    "kind" | "claudeBlocked" | "readWait"
  >
> {
  const s = _mailMessageSorts;
  const [w] = await db
    .select({
      waiting: sql`count(*)::int`.mapWith(Number),
      oldest: sql`min(${s.queuedAt})`.mapWith(nullable(s.queuedAt)),
    })
    .from(s)
    .where(and(inArray(s.state, [...UNSORTED_STATES]), isNotNull(s.queuedAt)));
  const [f] = await db
    .select({ failed: sql`count(*)::int`.mapWith(Number) })
    .from(s)
    .where(eq(s.state, "failed"));
  const [e] = await db
    .select({ error: s.error })
    .from(s)
    .where(
      and(isNotNull(s.error), inArray(s.state, ["held", "sorting", "failed"])),
    )
    .orderBy(sql`${s.queuedAt} desc nulls last`)
    .limit(1);
  const [t] = await db
    .select({ n: sql`count(*)::int`.mapWith(Number) })
    .from(s)
    .where(
      and(
        isNotNull(s.model),
        gte(s.sortedAt, new Date(wallNow("human-time") - 24 * 3_600_000)),
      ),
    );
  return {
    waiting: w?.waiting ?? 0,
    oldestQueuedAt: w?.oldest ? w.oldest.toISOString() : null,
    failed: f?.failed ?? 0,
    lastError: e?.error ?? null,
    sortedToday: t?.n ?? 0,
  };
}

/** These messages are no longer in their thread (deleted since they were queued): their sorts go. */
export async function dropMessages(
  batch: readonly QueuedSort[],
): Promise<string[]> {
  const threads = new Set<string>();
  for (const q of batch)
    await db.transaction(async (tx) => {
      await tx
        .delete(_mailMessageSorts)
        .where(
          and(
            eq(_mailMessageSorts.accountId, q.accountId),
            eq(_mailMessageSorts.messageId, q.messageId),
          ),
        );
      for (const t of await dropInvites(tx, q.accountId, [q.messageId]))
        threads.add(t);
    });
  return [...threads];
}
