import { and, eq, gte, inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import {
  serveCollection,
  serveValue,
} from "@plugins/network/plugins/live/server";
import {
  _mailAccounts,
  _mailThreads,
  onMailThreadsChanged,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  groupParcels,
  mailParcels,
  mailSuspiciousDeliveries,
  PARCEL_KEEP_DELIVERED_MS,
  PARCEL_KEEP_MS,
  parcelState,
  suspiciousDeliveries,
  type MailFact,
  type MailFactLink,
  type MailParcelRow,
  type MailSenderTrustUndo,
  type ParcelClearUndo,
  type ParcelMail,
  type SuspiciousDelivery,
} from "../../core";
import {
  _mailMessageSorts,
  _mailParcelClears,
  _mailTrustedSenders,
} from "./tables";

// Deliveries' data (`mail.parcels`, `mail.deliveries-suspicious`): local data
// only — the sorts whose fact is a delivery, each with what the cached thread
// knows of its message, merged into parcels (`groupParcels`, pure). Read
// whole (a few parcels a week) and re-read on every change the Mail cache
// announces, on a Clear and on a Sender is genuine.

const BIN = new Set<string>([roleMailboxId("spam"), roleMailboxId("trash")]);

/** A delivery sort, and its thread's cached summary when there is one. */
export type ParcelSource = {
  messageId: string;
  threadId: string;
  fact: Extract<MailFact, { kind: "delivery" }>;
  links: readonly MailFactLink[];
  /** When the sort was written: the mail's date when its thread left the cache. */
  sortedAt: Date;
  /** The sort's sender key (`list:` / `from:`); null: it had none. */
  senderKey: string | null;
  thread: {
    subject: string;
    messages: readonly {
      id: string;
      date: string;
      mailboxes: readonly string[];
      from: { name: string | null; address: string } | null;
    }[];
  } | null;
};

/**
 * The delivery mails Deliveries reads from `sources`: a message in Spam or
 * Trash, or gone from its cached thread, is left out; one whose thread left
 * the cache keeps its sort's time and no sender. A mail the model marked an
 * impostor is suspicious unless its sender key is in `trusted`. Pure.
 */
export function parcelMails(
  sources: readonly ParcelSource[],
  trusted: ReadonlySet<string>,
): ParcelMail[] {
  const out: ParcelMail[] = [];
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
      address: message?.from?.address ?? null,
      subject: s.thread?.subject ?? null,
      fact: s.fact,
      links: s.links,
      suspicious:
        s.fact.impostor === true &&
        !(s.senderKey !== null && trusted.has(s.senderKey)),
    });
  }
  return out;
}

/**
 * What Deliveries lists at `now`: every parcel not cleared, a delivered one
 * for {@link PARCEL_KEEP_DELIVERED_MS} after its last mail, any other for
 * {@link PARCEL_KEEP_MS}. Pure.
 */
export function shownParcels(
  parcels: readonly MailParcelRow[],
  cleared: ReadonlySet<string>,
  now: Date,
): MailParcelRow[] {
  return parcels.filter((p) => {
    if (p.detail.keys.some((k) => cleared.has(k))) return false;
    const age = now.getTime() - p.lastAt.getTime();
    const keep =
      parcelState(p, now).section === "gone"
        ? PARCEL_KEEP_DELIVERED_MS
        : PARCEL_KEEP_MS;
    return age <= keep;
  });
}

/**
 * Every delivery mail of the account(s) the Mail cache holds, by account,
 * from the sorts written in the window kept.
 */
async function loadParcelMails(): Promise<Map<string, ParcelMail[]>> {
  const s = _mailMessageSorts;
  const since = new Date(wallNow("lookback") - 2 * PARCEL_KEEP_MS);
  const sorts = await db
    .select({
      accountId: s.accountId,
      messageId: s.messageId,
      threadId: s.threadId,
      fact: s.fact,
      links: s.links,
      senderKey: s.senderKey,
      createdAt: s.createdAt,
    })
    .from(s)
    .innerJoin(_mailAccounts, eq(_mailAccounts.id, s.accountId))
    .where(
      and(
        eq(s.state, "sorted"),
        eq(s.kind, "delivery"),
        gte(s.createdAt, since),
      ),
    );
  const deliveries = sorts.filter(
    (r): r is typeof r & { fact: Extract<MailFact, { kind: "delivery" }> } =>
      r.fact !== null && r.fact.kind === "delivery",
  );
  const threads = new Map<string, ParcelSource["thread"]>();
  if (deliveries.length > 0) {
    const read = await db
      .select({
        accountId: _mailThreads.accountId,
        threadId: _mailThreads.threadId,
        summary: _mailThreads.summary,
      })
      .from(_mailThreads)
      .where(
        inArray(_mailThreads.threadId, [
          ...new Set(deliveries.map((r) => r.threadId)),
        ]),
      );
    for (const t of read)
      threads.set(`${t.accountId}/${t.threadId}`, t.summary);
  }
  const byAccount = new Map<string, ParcelSource[]>();
  for (const r of deliveries) {
    const source: ParcelSource = {
      messageId: r.messageId,
      threadId: r.threadId,
      fact: r.fact,
      links: r.links ?? [],
      sortedAt: r.createdAt,
      senderKey: r.senderKey,
      thread: threads.get(`${r.accountId}/${r.threadId}`) ?? null,
    };
    const list = byAccount.get(r.accountId);
    if (list === undefined) byAccount.set(r.accountId, [source]);
    else list.push(source);
  }
  const out = new Map<string, ParcelMail[]>();
  for (const [accountId, sources] of byAccount)
    out.set(accountId, parcelMails(sources, await trustedSenders(accountId)));
  return out;
}

async function trustedSenders(accountId: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: _mailTrustedSenders.senderKey })
    .from(_mailTrustedSenders)
    .where(eq(_mailTrustedSenders.accountId, accountId));
  return new Set(rows.map((r) => r.key));
}

async function clearedKeys(accountId: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: _mailParcelClears.key })
    .from(_mailParcelClears)
    .where(eq(_mailParcelClears.accountId, accountId));
  return new Set(rows.map((r) => r.key));
}

async function loadParcels(): Promise<MailParcelRow[]> {
  const now = new Date();
  const out: MailParcelRow[] = [];
  for (const [accountId, mails] of await loadParcelMails())
    out.push(
      ...shownParcels(groupParcels(mails), await clearedKeys(accountId), now),
    );
  return out;
}

/** Listeners of a Clear or a Sender is genuine: the served parcels re-read. */
const clearListeners = new Set<() => void>();

/** A write of the user's (a Clear, a trust and their undos): both reads re-read. */
function userChanged(): void {
  for (const listener of clearListeners) listener();
  mailSuspiciousDeliveriesServed.notify();
}

export const mailParcelsServed = serveCollection(mailParcels, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [],
    reason:
      "the delivery sorts, the Mail cache's threads and the user's Clears, read whole per answer",
    notified: {
      relations: [
        _mailMessageSorts,
        _mailThreads,
        _mailAccounts,
        _mailParcelClears,
        _mailTrustedSenders,
      ],
      reason:
        "a fact is written only by stage 2, which notifies the threads it sorted (mailCache.derivedChanged); the cache announces every thread it writes (onMailThreadsChanged); a Clear and a Sender is genuine notify their own listeners",
    },
  },
  all: () => loadParcels(),
  rows: async (ids) => {
    const want = new Set(ids);
    return (await loadParcels()).filter((r) => want.has(r.id));
  },
  whileSubscribed: (notify) => {
    const onClear = () => notify();
    clearListeners.add(onClear);
    const off = onMailThreadsChanged(() => notify());
    return () => {
      clearListeners.delete(onClear);
      off();
    };
  },
  throttleMs: 500,
});

export const mailSuspiciousDeliveriesServed = serveValue(
  mailSuspiciousDeliveries,
  {
    source: "external",
    changes: "notified",
    reads: {
      tables: [],
      reason:
        "the delivery sorts, the Mail cache's threads and the trusted senders, read whole",
      notified: {
        relations: [
          _mailMessageSorts,
          _mailThreads,
          _mailAccounts,
          _mailTrustedSenders,
        ],
        reason:
          "a fact is written only by stage 2, which notifies its threads; the cache announces every thread it writes; a Sender is genuine notifies it (userChanged)",
      },
    },
    loader: async (): Promise<{ mails: SuspiciousDelivery[] }> => {
      const all = [...(await loadParcelMails()).values()].flat();
      return { mails: suspiciousDeliveries(all) };
    },
    throttleMs: 1000,
  },
);

onMailThreadsChanged(() => mailSuspiciousDeliveriesServed.notify());

/**
 * Clears a parcel off Deliveries for good: every key it is known by is
 * recorded. Throws when no parcel shown has that id (already cleared, or
 * never one).
 */
export async function clearParcel(parcelId: string): Promise<ParcelClearUndo> {
  for (const [accountId, mails] of await loadParcelMails()) {
    const parcel = groupParcels(mails).find((p) => p.id === parcelId);
    if (parcel === undefined) continue;
    const keys = parcel.detail.keys;
    await db
      .insert(_mailParcelClears)
      .values(keys.map((key) => ({ accountId, key })))
      .onConflictDoNothing();
    userChanged();
    // A parcel shown had none of its keys cleared: undoing deletes them all.
    return { accountId, keys };
  }
  throw new Error(`[mail deliveries] no parcel ${parcelId} to clear`);
}

/** Undoes a Clear: its keys are deleted, so the parcel is served again. */
export async function undoClearParcel(undo: ParcelClearUndo): Promise<void> {
  await db
    .delete(_mailParcelClears)
    .where(
      and(
        eq(_mailParcelClears.accountId, undo.accountId),
        inArray(_mailParcelClears.key, [...undo.keys]),
      ),
    );
  userChanged();
}

/**
 * Sender is genuine: the sender of the suspicious delivery mail `messageId`
 * is trusted, so its delivery mails are tracked. Throws when no delivery
 * mail has that id, when its sort has no sender key, or when its sender is
 * already trusted (the mail was not suspicious).
 */
export async function trustSender(
  messageId: string,
): Promise<MailSenderTrustUndo> {
  const s = _mailMessageSorts;
  const [sort] = await db
    .select({ accountId: s.accountId, senderKey: s.senderKey })
    .from(s)
    .where(and(eq(s.messageId, messageId), eq(s.kind, "delivery")));
  if (sort === undefined)
    throw new Error(`[mail deliveries] no delivery mail ${messageId}`);
  if (sort.senderKey === null)
    throw new Error(
      `[mail deliveries] delivery mail ${messageId} has no sender to trust`,
    );
  const inserted = await db
    .insert(_mailTrustedSenders)
    .values({ accountId: sort.accountId, senderKey: sort.senderKey })
    .onConflictDoNothing()
    .returning({ senderKey: _mailTrustedSenders.senderKey });
  if (inserted.length === 0)
    throw new Error(
      `[mail deliveries] ${sort.senderKey} is already a trusted sender`,
    );
  userChanged();
  return { accountId: sort.accountId, senderKey: sort.senderKey };
}

/** Undoes a Sender is genuine: the sender is trusted no more. */
export async function undoTrustSender(
  undo: MailSenderTrustUndo,
): Promise<void> {
  await db
    .delete(_mailTrustedSenders)
    .where(
      and(
        eq(_mailTrustedSenders.accountId, undo.accountId),
        eq(_mailTrustedSenders.senderKey, undo.senderKey),
      ),
    );
  userChanged();
}
