import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { serveCollection } from "@plugins/network/plugins/live/server";
import {
  _mailAccounts,
  _mailThreads,
  onMailThreadsChanged,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  factWhen,
  isUpcomingFact,
  mailUpcoming,
  UPCOMING_KINDS,
  UPCOMING_PAST_MS,
  upcomingTitle,
  type MailFact,
  type MailUpcomingRow,
  type UpcomingHideUndo,
} from "../../core";
import { _mailMessageSorts, _mailUpcomingHides } from "./tables";

// `mail.upcoming` (design §4): local data only — the sorts stage 2 wrote a
// dated fact on, each with what the cached thread knows of its message. Read
// whole (a few a day, never backfilled) and re-read on every change the Mail
// cache announces: a sort's answer (`mailCache.derivedChanged`), a triage op,
// a sync step.

const INBOX = roleMailboxId("inbox");
const BIN = new Set<string>([roleMailboxId("spam"), roleMailboxId("trash")]);

/** A sort with a fact, and its thread's cached summary when there is one. */
export type UpcomingSource = {
  messageId: string;
  threadId: string;
  fact: MailFact;
  /** The cached thread (null: evicted, or not read yet). */
  thread: {
    subject: string;
    messages: readonly {
      id: string;
      date: string;
      mailboxes: readonly string[];
      unread: boolean;
      from: { name: string | null; address: string } | null;
    }[];
  } | null;
};

/**
 * The rows Upcoming lists from `sources`, soonest first (then by message id):
 * a dated fact of an Upcoming kind, not older than {@link UPCOMING_PAST_MS}
 * before `now`, its message not in Spam or Trash (nor gone from its cached
 * thread). Pure.
 */
export function upcomingRows(
  sources: readonly UpcomingSource[],
  now: Date,
): MailUpcomingRow[] {
  const floor = now.getTime() - UPCOMING_PAST_MS;
  const rows: MailUpcomingRow[] = [];
  for (const s of sources) {
    const fact = s.fact;
    if (!isUpcomingFact(fact)) continue;
    const when = factWhen(fact);
    if (when === null || when.getTime() < floor) continue;
    const message =
      s.thread?.messages.find((m) => m.id === s.messageId) ?? null;
    // A cached thread that no longer holds the message: it was deleted.
    if (s.thread !== null && message === null) continue;
    if (message !== null && message.mailboxes.some((b) => BIN.has(b))) continue;
    rows.push({
      id: s.messageId,
      threadId: s.threadId,
      title: upcomingTitle(fact),
      kind: fact.kind,
      when,
      place:
        fact.kind === "event" || fact.kind === "booking"
          ? (fact.place ?? null)
          : null,
      from:
        message?.from === null || message === null
          ? null
          : (message.from.name ?? message.from.address),
      receivedAt: message === null ? null : new Date(message.date),
      done: message === null ? null : !message.mailboxes.includes(INBOX),
      // A start has a time of day unless the mail said a whole day; every
      // other date is a day.
      allDay:
        fact.kind === "event" || fact.kind === "booking" ? fact.allDay : true,
      unread: message?.unread ?? false,
      fact,
    });
  }
  return rows.sort(
    (a, b) =>
      a.when.getTime() - b.when.getTime() ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Every dated sort of the account(s) Mail holds, with its cached thread. */
async function loadUpcoming(): Promise<MailUpcomingRow[]> {
  const s = _mailMessageSorts;
  const sorts = await db
    .select({
      accountId: s.accountId,
      messageId: s.messageId,
      threadId: s.threadId,
      fact: s.fact,
    })
    .from(s)
    .innerJoin(_mailAccounts, eq(_mailAccounts.id, s.accountId))
    .where(
      and(
        eq(s.state, "sorted"),
        isNotNull(s.fact),
        inArray(s.kind, [...UPCOMING_KINDS]),
      ),
    );
  const hidden = new Set(
    (
      await db
        .select({
          accountId: _mailUpcomingHides.accountId,
          messageId: _mailUpcomingHides.messageId,
        })
        .from(_mailUpcomingHides)
    ).map((h) => `${h.accountId}/${h.messageId}`),
  );
  const dated = sorts.filter(
    (r): r is typeof r & { fact: MailFact } =>
      r.fact !== null &&
      isUpcomingFact(r.fact) &&
      !hidden.has(`${r.accountId}/${r.messageId}`),
  );
  const threads = new Map<string, UpcomingSource["thread"]>();
  if (dated.length > 0) {
    const read = await db
      .select({
        accountId: _mailThreads.accountId,
        threadId: _mailThreads.threadId,
        summary: _mailThreads.summary,
      })
      .from(_mailThreads)
      .where(
        inArray(_mailThreads.threadId, [
          ...new Set(dated.map((r) => r.threadId)),
        ]),
      );
    for (const t of read)
      threads.set(`${t.accountId}/${t.threadId}`, t.summary);
  }
  return upcomingRows(
    dated.map((r) => ({
      messageId: r.messageId,
      threadId: r.threadId,
      fact: r.fact,
      thread: threads.get(`${r.accountId}/${r.threadId}`) ?? null,
    })),
    new Date(),
  );
}

/** Listeners of a Hide: the served rows re-read. */
const hideListeners = new Set<() => void>();

export const mailUpcomingServed = serveCollection(mailUpcoming, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [],
    reason: "the sorts and the Mail cache's threads, read whole per answer",
    notified: {
      relations: [
        _mailMessageSorts,
        _mailThreads,
        _mailAccounts,
        _mailUpcomingHides,
      ],
      reason:
        "a fact is written only by stage 2, which notifies the threads it sorted (mailCache.derivedChanged); the cache announces every thread it writes (onMailThreadsChanged); a Hide notifies its own listeners",
    },
  },
  all: () => loadUpcoming(),
  rows: async (ids) => {
    const want = new Set(ids);
    return (await loadUpcoming()).filter((r) => want.has(r.id));
  },
  whileSubscribed: (notify) => {
    const onHide = () => notify();
    hideListeners.add(onHide);
    const off = onMailThreadsChanged(() => notify());
    return () => {
      hideListeners.delete(onHide);
      off();
    };
  },
  throttleMs: 500,
});

/**
 * Hides an Upcoming row (its id: the message id) for good. Throws when no
 * dated sort has that message (never one).
 */
export async function hideUpcoming(
  messageId: string,
): Promise<UpcomingHideUndo> {
  const [sort] = await db
    .select({ accountId: _mailMessageSorts.accountId })
    .from(_mailMessageSorts)
    .where(eq(_mailMessageSorts.messageId, messageId))
    .limit(1);
  if (sort === undefined)
    throw new Error(`[mail upcoming] no sorted message ${messageId} to hide`);
  await db
    .insert(_mailUpcomingHides)
    .values({ accountId: sort.accountId, messageId })
    .onConflictDoNothing();
  for (const listener of hideListeners) listener();
  return { accountId: sort.accountId, messageId };
}

/** Undoes a Hide: the row is served again. */
export async function undoHideUpcoming(undo: UpcomingHideUndo): Promise<void> {
  await db
    .delete(_mailUpcomingHides)
    .where(
      and(
        eq(_mailUpcomingHides.accountId, undo.accountId),
        eq(_mailUpcomingHides.messageId, undo.messageId),
      ),
    );
  for (const listener of hideListeners) listener();
}
