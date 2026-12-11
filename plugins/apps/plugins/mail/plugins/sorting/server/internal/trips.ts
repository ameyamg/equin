import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { serveCollection } from "@plugins/network/plugins/live/server";
import {
  _mailAccounts,
  _mailThreads,
  onMailThreadsChanged,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  groupTrips,
  mailTrips,
  threadTrips,
  type MailBookingFact,
  type MailJourney,
  type MailTripRow,
  type TripMail,
} from "../../core";
import { _mailMessageSorts } from "./tables";
import { userZone } from "./zone";

// Trips' data (`mail.trips`): local data only — the sorts whose fact is a
// booking or that name a journey, each with what the cached thread knows of
// its message, merged into trips (`groupTrips`, pure). Read whole (a few
// trips a year, from new mail only) and re-read on every change the Mail
// cache announces. Every such mail ever sorted is read, never a window: the
// Inbox folds a trip's mail under it for as long as the mail is there
// (`threadTripsOf`, the sorting deriver's `trip`), and a window would split
// an old trip off its id. Mirrors `parcels.ts`.

const BIN = new Set<string>([roleMailboxId("spam"), roleMailboxId("trash")]);

/** A booking or journey sort, and its thread's cached summary when there is one. */
export type TripSource = {
  messageId: string;
  threadId: string;
  fact: MailBookingFact | null;
  journey: MailJourney | null;
  /** When the sort was written: the mail's date when its thread left the cache. */
  sortedAt: Date;
  thread: {
    messages: readonly {
      id: string;
      date: string;
      mailboxes: readonly string[];
      from: { name: string | null; address: string } | null;
    }[];
  } | null;
};

/**
 * The trip mails `sources` make: a message in Spam or Trash, or gone from
 * its cached thread, is left out; one whose thread left the cache keeps its
 * sort's time and no sender. Pure.
 */
export function tripMails(sources: readonly TripSource[]): TripMail[] {
  const out: TripMail[] = [];
  for (const s of sources) {
    const message =
      s.thread?.messages.find((m) => m.id === s.messageId) ?? null;
    if (s.thread !== null && message === null) continue;
    if (message !== null && message.mailboxes.some((b) => BIN.has(b))) continue;
    out.push({
      messageId: s.messageId,
      threadId: s.threadId,
      sentAt: message === null ? s.sortedAt : new Date(message.date),
      from:
        message?.from == null
          ? null
          : (message.from.name ?? message.from.address),
      fact: s.fact,
      journey: s.journey,
    });
  }
  return out;
}

/** Every trip mail of the account(s) the Mail cache holds, by account. */
async function loadTripMails(): Promise<Map<string, TripMail[]>> {
  const s = _mailMessageSorts;
  const sorts = await db
    .select({
      accountId: s.accountId,
      messageId: s.messageId,
      threadId: s.threadId,
      fact: s.fact,
      journey: s.journey,
      createdAt: s.createdAt,
    })
    .from(s)
    .innerJoin(_mailAccounts, eq(_mailAccounts.id, s.accountId))
    .where(
      and(
        eq(s.state, "sorted"),
        or(eq(s.kind, "booking"), isNotNull(s.journey)),
      ),
    );
  const threads = new Map<string, TripSource["thread"]>();
  if (sorts.length > 0) {
    const read = await db
      .select({
        accountId: _mailThreads.accountId,
        threadId: _mailThreads.threadId,
        summary: _mailThreads.summary,
      })
      .from(_mailThreads)
      .where(
        inArray(_mailThreads.threadId, [
          ...new Set(sorts.map((r) => r.threadId)),
        ]),
      );
    for (const t of read)
      threads.set(`${t.accountId}/${t.threadId}`, t.summary);
  }
  const byAccount = new Map<string, TripSource[]>();
  for (const r of sorts) {
    const source: TripSource = {
      messageId: r.messageId,
      threadId: r.threadId,
      fact: r.fact?.kind === "booking" ? r.fact : null,
      journey: r.journey,
      sortedAt: r.createdAt,
      thread: threads.get(`${r.accountId}/${r.threadId}`) ?? null,
    };
    const list = byAccount.get(r.accountId);
    if (list === undefined) byAccount.set(r.accountId, [source]);
    else list.push(source);
  }
  return new Map(
    [...byAccount].map(([accountId, sources]) => [
      accountId,
      tripMails(sources),
    ]),
  );
}

/**
 * Bumped by every change the trips can move with: a thread the cache wrote
 * or a sort it was told of (`onMailThreadsChanged` — stage 2's answers
 * notify through `mailCache.derivedChanged`). The read made before is not
 * reused.
 */
let tripGeneration = 0;
type TripMemo = {
  generation: number;
  mails: Promise<Map<string, TripMail[]>>;
  /** Each account's thread → trip, made from `mails` when first asked. */
  threads: Promise<Map<string, Map<string, string>>> | null;
};
let tripMemo: TripMemo | null = null;

/**
 * The trip mails as of the last change, read once per change and shared by
 * every reader: the sorting deriver asks on each chunk of every Inbox read,
 * the served trips on each answer. A failed read is not kept: the next
 * reader reads again.
 */
function currentTrips(): TripMemo {
  if (tripMemo?.generation === tripGeneration) return tripMemo;
  const memo: TripMemo = {
    generation: tripGeneration,
    mails: loadTripMails().catch((err: unknown) => {
      if (tripMemo === memo) tripMemo = null;
      throw err;
    }),
    threads: null,
  };
  tripMemo = memo;
  return memo;
}

onMailThreadsChanged(() => {
  tripGeneration += 1;
});

/** Which trip each of the account's threads belongs to (`t:<id>`): the Inbox folds a trip's mail under it. */
export async function threadTripsOf(
  accountId: string,
): Promise<ReadonlyMap<string, string>> {
  const memo = currentTrips();
  const zone = userZone();
  memo.threads ??= memo.mails.then(
    (all) =>
      new Map([...all].map(([id, mails]) => [id, threadTrips(mails, zone)])),
  );
  return (await memo.threads).get(accountId) ?? new Map();
}

async function loadTrips(): Promise<MailTripRow[]> {
  const zone = userZone();
  const out: MailTripRow[] = [];
  for (const mails of (await currentTrips().mails).values())
    out.push(...groupTrips(mails, zone));
  return out;
}

export const mailTripsServed = serveCollection(mailTrips, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [],
    reason:
      "the booking and journey sorts and the Mail cache's threads, read whole per answer",
    notified: {
      relations: [_mailMessageSorts, _mailThreads, _mailAccounts],
      reason:
        "a fact or a journey is written only by stage 1 (a given sort, inside the summary write the cache announces) and stage 2, which notifies the threads it sorted (mailCache.derivedChanged); the cache announces every thread it writes (onMailThreadsChanged)",
    },
  },
  all: () => loadTrips(),
  rows: async (ids) => {
    const want = new Set(ids);
    return (await loadTrips()).filter((r) => want.has(r.id));
  },
  whileSubscribed: (notify) => onMailThreadsChanged(() => notify()),
  throttleMs: 500,
});
