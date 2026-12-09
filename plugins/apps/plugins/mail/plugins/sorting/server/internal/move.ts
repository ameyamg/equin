import { z } from "zod";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { db, writeAtomically } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { defineJob, type EnqueueTx } from "@plugins/infra/plugins/jobs/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  mailCache,
  mailCacheReads,
  MailThreadUnavailableError,
  onMailThreadsChanged,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import type {
  MailOpUndo,
  MailThreadOp,
} from "@plugins/apps/plugins/mail/plugins/cache/core";
import type { ThreadSummary } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  isSortable,
  mailSortCorrectionIdKind,
  mailThreadSort,
  senderKeyOf,
  senderOfKey,
  type MailBundleId,
  type MailFact,
  type MailFactLink,
  type MailSortBy,
  type MailSortState,
  type MailSortUndo,
  type MailThreadSort,
} from "../../core";
import { sortingEnabled } from "./deriver";
import { notifySortsQueued } from "./hold";
import {
  _mailMessageSorts,
  _mailSenderMemo,
  _mailSenderRules,
  _mailSortCorrections,
} from "./tables";

// The reader's half of a thread's sort (design §1 "Corrections", §4 the
// cards): `mail-sorting.thread` — the message a thread is sorted by and its
// newest fact's card — and the user's move with its undo.

/** A stored sort, as the reader's view reads it. */
export type StoredSortView = {
  state: MailSortState;
  bundle: string | null;
  needs: boolean | null;
  by: MailSortBy | null;
  senderKey: string | null;
  fact: MailFact | null;
  links: readonly MailFactLink[] | null;
};

/**
 * The received messages a thread is sorted by, newest first: sortable
 * (`isSortable`), held new mail left out (as its row leaves it out).
 */
function sortedByNewest(
  s: ThreadSummary,
  sorts: ReadonlyMap<string, { state: MailSortState }>,
): ThreadSummary["messages"] {
  return s.messages
    .filter(isSortable)
    .filter((m) => sorts.get(m.id as string)?.state !== "held")
    .sort((a, b) => b.date.getTime() - a.date.getTime());
}

/**
 * The thread's sort as the reader shows it (pure): its newest received
 * message's sort (a message with no sort row yet reads `sorting`), its
 * sender's user rule, and the card of the newest sorted message with a fact
 * — the same message the row's fact comes from (`threadDerived`).
 */
export function threadSortView(
  s: ThreadSummary,
  sorts: ReadonlyMap<string, StoredSortView>,
  userRuleOf: (senderKey: string) => { bundle: string; needs: boolean } | null,
): MailThreadSort {
  const newestFirst = sortedByNewest(s, sorts);
  const head = newestFirst[0];
  let sort: MailThreadSort["sort"] = null;
  if (head !== undefined) {
    const row = sorts.get(head.id as string);
    const key = row?.senderKey ?? senderKeyOf(head);
    sort = {
      messageId: head.id as string,
      state: row?.state ?? "sorting",
      bundle: row?.bundle ?? null,
      needs: row?.needs ?? null,
      by: row?.by ?? null,
      sender: senderOfKey(key),
      userRule: key === null ? null : userRuleOf(key),
    };
  }
  let card: MailThreadSort["card"] = null;
  for (const m of newestFirst) {
    const row = sorts.get(m.id as string);
    if (row?.state !== "sorted" || row.fact === null) continue;
    card = {
      messageId: m.id as string,
      fact: row.fact,
      links: [...(row.links ?? [])],
    };
    break;
  }
  return { sort, card };
}

/** The thread's summary and account, or the reader's refusal. */
export async function summaryOf(
  threadId: string,
): Promise<{ accountId: string; summary: ThreadSummary }> {
  let read;
  try {
    read = await mailCache.threadSummary(threadId);
  } catch (err) {
    if (err instanceof MailThreadUnavailableError)
      throw mailThreadSort.refuse(err.reason, err.message);
    throw err;
  }
  if (read === null)
    throw mailThreadSort.refuse("gone", `no thread ${threadId}`);
  return read;
}

async function loadThreadSort(threadId: string): Promise<MailThreadSort> {
  const { accountId, summary } = await summaryOf(threadId);
  if (!sortingEnabled()) return { sort: null, card: null };
  const s = _mailMessageSorts;
  const rows = await db
    .select({
      messageId: s.messageId,
      state: s.state,
      bundle: s.bundle,
      needs: s.needs,
      by: s.by,
      senderKey: s.senderKey,
      fact: s.fact,
      links: s.links,
    })
    .from(s)
    .where(
      and(
        eq(s.accountId, accountId),
        inArray(
          s.messageId,
          summary.messages.map((m) => m.id as string),
        ),
      ),
    );
  const sorts = new Map(rows.map((r) => [r.messageId, r]));
  const keys = [
    ...new Set(
      summary.messages
        .filter(isSortable)
        .map((m) => sorts.get(m.id as string)?.senderKey ?? senderKeyOf(m))
        .filter((k): k is string => k !== null),
    ),
  ];
  const rules = new Map<string, { bundle: string; needs: boolean }>();
  if (keys.length > 0) {
    for (const r of await db
      .select()
      .from(_mailSenderRules)
      .where(
        and(
          eq(_mailSenderRules.accountId, accountId),
          inArray(_mailSenderRules.senderKey, keys),
        ),
      ))
      rules.set(r.senderKey, { bundle: r.bundle, needs: r.needs });
  }
  return threadSortView(summary, sorts, (k) => rules.get(k) ?? null);
}

export const mailThreadSortServed = serveValue(mailThreadSort, {
  source: "external",
  changes: "notified",
  // The cache's summary (and its providers', when not cached) and this
  // plugin's sorts and rules, which move only through stage 1, stage 2 and
  // a move — each notifying its threads (`mailCache.derivedChanged`), which
  // the cache announces (`onMailThreadsChanged`).
  // The cache's reads include its row derivers' — this plugin's sorts and
  // rules (the sorting deriver's `reads`), which move only through stage 1,
  // stage 2 and a move, each notifying its threads.
  reads: mailCacheReads,
  loader: ({ id }) => loadThreadSort(id),
  throttleMs: 500,
});

onMailThreadsChanged((ids) => {
  if (ids === undefined) mailThreadSortServed.notify();
  else for (const id of ids) mailThreadSortServed.notify({ id });
});

/** What a move reads and calls besides the database (tests pass their own). */
export type MoveDeps = {
  enabled: () => boolean;
  summary: (
    threadId: string,
  ) => Promise<{ accountId: string; summary: ThreadSummary }>;
  apply: (ids: readonly string[], op: MailThreadOp) => Promise<MailOpUndo[]>;
  /** These threads' rows moved. */
  changed: (threadIds: readonly string[]) => void;
  /** Some messages wait for the model again. */
  queued: () => void;
};

const MOVE_DEPS: MoveDeps = {
  enabled: sortingEnabled,
  summary: summaryOf,
  apply: async (ids, op) => (await mailCache.apply(ids, op)).undo,
  changed: (ids) => mailCache.derivedChanged(ids),
  queued: () => notifySortsQueued("old"),
};

export type MoveRequest = {
  threadId: string;
  bundle: MailBundleId;
  needs: boolean;
  always: boolean;
  removeLabels: readonly string[];
};

const SORT_BEFORE = {
  messageId: _mailMessageSorts.messageId,
  threadId: _mailMessageSorts.threadId,
  state: _mailMessageSorts.state,
  bundle: _mailMessageSorts.bundle,
  needs: _mailMessageSorts.needs,
  by: _mailMessageSorts.by,
  rule: _mailMessageSorts.rule,
  sortedAt: _mailMessageSorts.sortedAt,
};

type SortBefore = {
  messageId: string;
  threadId: string;
  state: MailSortState;
  bundle: string | null;
  needs: boolean | null;
  by: MailSortBy | null;
  rule: string | null;
  sortedAt: Date | null;
};

function beforeOf(r: SortBefore): MailSortUndo["sorts"][number] {
  return {
    messageId: r.messageId,
    state: r.state,
    bundle: r.bundle,
    needs: r.needs,
    by: r.by,
    rule: r.rule,
    sortedAt: r.sortedAt === null ? null : r.sortedAt.toISOString(),
  };
}

/**
 * "Move to another bundle" (design §1, "Corrections"): the thread's newest
 * received message sorted by the user (`by: user`, `rule: user`: never
 * overwritten, kept by a re-sort), a correction recorded and the sender's
 * memo started over. `always`: the sender's rule too, and the sender's mail
 * a rule, the memo or the model sorted re-sorted to it locally — one
 * update, no model call (a message the user moved keeps its move). Labels
 * named are taken off first (a bundled label wins over any sort). Answers
 * what undoes it all.
 */
export async function moveSort(
  req: MoveRequest,
  deps: MoveDeps = MOVE_DEPS,
): Promise<MailSortUndo> {
  if (!deps.enabled())
    throw new HttpError(
      409,
      "Mail sorting is off (Settings → Config → mail-sorting)",
    );
  const { accountId, summary } = await deps.summary(req.threadId);
  const s = _mailMessageSorts;
  const existing = await db
    .select()
    .from(s)
    .where(
      and(
        eq(s.accountId, accountId),
        inArray(
          s.messageId,
          summary.messages.map((m) => m.id as string),
        ),
      ),
    );
  const head = sortedByNewest(
    summary,
    new Map(existing.map((r) => [r.messageId, r])),
  )[0];
  if (head === undefined)
    throw new HttpError(400, "This conversation has no received mail to sort");
  const messageId = head.id as string;
  const own = existing.find((r) => r.messageId === messageId) ?? null;
  const senderKey = own?.senderKey ?? senderKeyOf(head);
  const labels: MailOpUndo[] =
    req.removeLabels.length === 0
      ? []
      : await deps.apply([req.threadId], {
          kind: "labels",
          add: [],
          remove: [...req.removeLabels],
        });
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    const sorts: MailSortUndo["sorts"] = [];
    const threads = new Set<string>([req.threadId]);
    if (own !== null) sorts.push(beforeOf(own));
    else
      sorts.push({
        messageId,
        // No row before: the undo puts back "not sorted yet".
        state: "sorting",
        bundle: null,
        needs: null,
        by: null,
        rule: null,
        sortedAt: null,
      });
    const set = {
      state: "sorted" as const,
      bundle: req.bundle,
      needs: req.needs,
      by: "user" as const,
      rule: "user",
      sortedAt: now,
      error: null,
      failure: null,
      failedAsk: null,
    };
    await tx
      .insert(s)
      .values({
        accountId,
        messageId,
        threadId: req.threadId,
        senderKey,
        ...set,
      })
      .onConflictDoUpdate({ target: [s.accountId, s.messageId], set });
    let rule: MailSortUndo["rule"] = null;
    if (req.always && senderKey !== null) {
      const r = _mailSenderRules;
      const [prev] = await tx
        .select()
        .from(r)
        .where(and(eq(r.accountId, accountId), eq(r.senderKey, senderKey)));
      rule = {
        senderKey,
        before:
          prev === undefined
            ? null
            : { bundle: prev.bundle, needs: prev.needs },
      };
      await tx
        .insert(r)
        .values({ accountId, senderKey, bundle: req.bundle, needs: req.needs })
        .onConflictDoUpdate({
          target: [r.accountId, r.senderKey],
          set: { bundle: req.bundle, needs: req.needs },
        });
      // The sender's other mail, as the rule would have sorted it: every
      // sort but the user's own moves.
      const others = and(
        eq(s.accountId, accountId),
        eq(s.senderKey, senderKey),
        ne(s.messageId, messageId),
        or(isNull(s.by), ne(s.by, "user")),
      );
      const before = await tx.select(SORT_BEFORE).from(s).where(others);
      if (before.length > 0) {
        for (const b of before) {
          sorts.push(beforeOf(b));
          threads.add(b.threadId);
        }
        await tx
          .update(s)
          .set({ ...set, by: "rule" as const })
          .where(others);
      }
    }
    if (senderKey !== null) {
      // A correction says the memo's agreement was wrong: it starts over.
      await tx
        .update(_mailSenderMemo)
        .set({ agreeCount: 0 })
        .where(
          and(
            eq(_mailSenderMemo.accountId, accountId),
            eq(_mailSenderMemo.senderKey, senderKey),
          ),
        );
    }
    const [correction] = await tx
      .insert(_mailSortCorrections)
      .values({
        id: mailSortCorrectionIdKind.mint(),
        accountId,
        messageId,
        senderKey,
        fromBundle: own?.bundle ?? null,
        fromNeeds: own?.needs ?? null,
        toBundle: req.bundle,
        toNeeds: req.needs,
        always: req.always,
      })
      .returning({ id: _mailSortCorrections.id });
    return {
      accountId,
      threadIds: [...threads],
      sorts,
      rule,
      correctionId: correction!.id,
      labels,
    } satisfies MailSortUndo;
  });
  deps.changed(result.threadIds);
  return result;
}

/** Undoes a move: its sorts, its rule, its correction and its labels as they were. */
export async function undoMove(
  u: MailSortUndo,
  deps: MoveDeps = MOVE_DEPS,
): Promise<void> {
  const s = _mailMessageSorts;
  const r = _mailSenderRules;
  // Every write names its own row (a sort, the rule, the correction), none
  // reads another's effect: one statement.
  await writeAtomically(db, [
    ...u.sorts.map((b) =>
      db
        .update(s)
        .set({
          state: b.state,
          bundle: b.bundle,
          needs: b.needs,
          by: b.by,
          rule: b.rule,
          sortedAt: b.sortedAt === null ? null : new Date(b.sortedAt),
        })
        .where(and(eq(s.accountId, u.accountId), eq(s.messageId, b.messageId))),
    ),
    u.rule === null
      ? null
      : u.rule.before === null
        ? db
            .delete(r)
            .where(
              and(
                eq(r.accountId, u.accountId),
                eq(r.senderKey, u.rule.senderKey),
              ),
            )
        : db
            .update(r)
            .set(u.rule.before)
            .where(
              and(
                eq(r.accountId, u.accountId),
                eq(r.senderKey, u.rule.senderKey),
              ),
            ),
    db
      .delete(_mailSortCorrections)
      .where(
        and(
          eq(_mailSortCorrections.accountId, u.accountId),
          eq(_mailSortCorrections.id, u.correctionId),
        ),
      ),
  ]);
  for (const l of u.labels) await deps.apply(l.ids, l.op);
  deps.changed(u.threadIds);
  // A message put back to "not sorted yet" waits for the model again.
  if (u.sorts.some((b) => b.state !== "sorted")) deps.queued();
}

/**
 * A code's expiry (design §1.5, `needsUntil`): its thread's `needsYou` turns
 * false past it (read at read time), so at that instant the thread's rows
 * are re-read and it drops out of the Inbox into its bundle — a re-filing,
 * never Done. A durable delayed job, not a timer in memory.
 */
export const mailSortingNeedsUntilJob = defineJob({
  name: "mail-sorting.needs-until",
  description:
    "Re-files a conversation whose code just expired: it leaves the Inbox for its bundle (never marked Done).",
  hold: "instant",
  input: z.object({ threadIds: z.array(z.string()).max(100) }),
  event: z.never(),
  dedup: "none",
  run: async ({ input }) => {
    mailCache.derivedChanged(input.threadIds);
  },
});

/** Schedules the re-filing of these threads at `at`, in the caller's transaction. */
export async function scheduleNeedsUntil(
  at: Date,
  threadIds: readonly string[],
  tx: EnqueueTx,
): Promise<void> {
  await mailSortingNeedsUntilJob.enqueue(
    { threadIds: [...threadIds] },
    { runAt: at, tx },
  );
}
