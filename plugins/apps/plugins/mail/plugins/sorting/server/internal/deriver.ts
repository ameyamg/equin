import { and, eq, inArray, type SQL } from "drizzle-orm";
import type { Filter } from "@plugins/network/plugins/live/plugins/filter/core";
import { db } from "@plugins/database/server";
import { candidateClause } from "./candidate-clause";
import { getConfig } from "@plugins/config_v2/server";
import {
  _mailMailboxes,
  defineMailRowDeriver,
  mailCache,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import type { MailDerivedRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type {
  Mailbox,
  MailboxId,
  ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  heldOnArrival,
  isSortable,
  MAIL_HOLD_MS,
  mailBundlesConfig,
  mailSortingConfig,
  senderKeyOf,
  stage1,
  threadDerived,
  threadLabelBundle,
  type MailMessageSort,
} from "../../core";
import {
  _mailGivenSorts,
  _mailMessageSorts,
  _mailInvites,
  _mailTrustedSenders,
} from "./tables";
import { threadParcelsOf } from "./parcels";
import { threadTripsOf } from "./trips";
import { notifySortsQueued, scheduleHoldDeadline } from "./hold";
import { givenSortsOf } from "./given";
import { applyInvites } from "./invite-facts";
import { scheduleNeedsUntil } from "./move";
import { userZone } from "./zone";

/** Sorting is on (Settings → Config → mail-sorting), read per use. */
export function sortingEnabled(): boolean {
  return getConfig(mailSortingConfig).enabled;
}

/**
 * Stage 1 (design §1): every received message the cache sees for the first
 * time — in the summaries it just read from the provider — is sorted from
 * a sort given with it (`mail_given_sorts`: a host with no model, the
 * website's demo), else left `sorting` and queued for the model — every
 * bundle is the model's. A message already sorted keeps its sort (a sort
 * is made once).
 */
export async function sortNew(
  accountId: string,
  summaries: readonly ThreadSummary[],
  ctx: { arrived: ReadonlySet<string> },
): Promise<void> {
  if (!sortingEnabled()) return;
  const candidates = summaries.flatMap((s) =>
    s.messages.filter(isSortable).map((m) => ({ thread: s.id as string, m })),
  );
  if (candidates.length === 0) return;
  const known = new Set(
    (
      await db
        .select({ messageId: _mailMessageSorts.messageId })
        .from(_mailMessageSorts)
        .where(
          and(
            eq(_mailMessageSorts.accountId, accountId),
            inArray(
              _mailMessageSorts.messageId,
              candidates.map((c) => c.m.id as string),
            ),
          ),
        )
    ).map((r) => r.messageId),
  );
  const fresh = candidates.filter((c) => !known.has(c.m.id as string));
  if (fresh.length === 0) return;
  const given = await givenSortsOf(
    accountId,
    fresh.map((c) => ({ id: c.m.id as string, date: c.m.date })),
    userZone(),
  );
  const now = new Date();
  const heldUntil = new Date(now.getTime() + MAIL_HOLD_MS);
  let held = false;
  // Two summaries of one batch may name the same message (a thread listed
  // twice): one sort each.
  const rows = new Map<string, typeof _mailMessageSorts.$inferInsert>();
  // A code given as needing the user is re-filed when it expires.
  const needsUntil: { at: Date; threadId: string }[] = [];
  for (const { thread, m } of fresh) {
    const key = senderKeyOf(m);
    const g = given.get(m.id as string);
    if (g !== undefined) {
      rows.set(m.id as string, {
        accountId,
        messageId: m.id as string,
        threadId: thread,
        state: "sorted",
        bundle: g.bundle,
        needs: g.needs,
        by: "given",
        kind: g.fact?.kind ?? null,
        fact: g.fact,
        links: g.links,
        needsUntil: g.needsUntil,
        journey: g.journey,
        senderKey: key,
        sortedAt: now,
      });
      if (g.needsUntil !== null && g.needsUntil > now)
        needsUntil.push({ at: g.needsUntil, threadId: thread });
      continue;
    }
    const sort = stage1(m);
    // Every message not given a sort is queued for the model at once: the
    // queue is this row (durable), and the model's lanes read each body
    // themselves. New mail is held (hidden) meanwhile and sorted in the
    // sync tier (design §2); other mail waits in the drain, showing
    // "sorting…", whether or not a view still shows it (the enricher only
    // reads the rows on screen first, so they lead the drain).
    const hold = heldOnArrival(sort, m, ctx.arrived.has(sort.messageId), now);
    if (hold) held = true;
    rows.set(sort.messageId, {
      accountId,
      messageId: sort.messageId,
      threadId: thread,
      state: hold ? "held" : sort.state,
      ...(hold ? { heldUntil } : {}),
      ...(sort.state === "sorting" ? { queuedAt: now } : {}),
      bundle: sort.bundle,
      needs: sort.needs,
      by: sort.by,
      rule: sort.rule,
      senderKey: key,
      sortedAt: sort.state === "sorted" ? now : null,
    });
  }
  // The held rows and their deadline run commit together: a hold with no
  // deadline would hide its thread for good once Claude Code cannot sort it.
  let invited: string[] = [];
  const inserted = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(_mailMessageSorts)
      .values([...rows.values()])
      .onConflictDoNothing()
      .returning({
        state: _mailMessageSorts.state,
        messageId: _mailMessageSorts.messageId,
      });
    // A sort written again (a gone bundle's re-sort) gets back the event of
    // the calendar invite its message carries.
    invited = await applyInvites(
      tx,
      accountId,
      inserted.map((r) => r.messageId),
    );
    if (held && inserted.some((r) => r.state === "held"))
      await scheduleHoldDeadline(heldUntil, tx);
    for (const { at, threadId } of needsUntil)
      await scheduleNeedsUntil(at, [threadId], tx);
    return inserted;
  });
  // Another revision of the same event, in another thread, may have lost
  // its fact: those threads are re-read (this one is, by the cache's write).
  if (invited.length > 0) mailCache.derivedChanged(invited);
  if (inserted.some((r) => r.state === "held")) notifySortsQueued("new");
  if (inserted.some((r) => r.state === "sorting")) notifySortsQueued("old");
}

/** The account's mailboxes as the label tree needs them. */
async function labelTree(accountId: string): Promise<Map<string, Mailbox>> {
  const rows = await db
    .select({
      id: _mailMailboxes.mailboxId,
      name: _mailMailboxes.name,
      kind: _mailMailboxes.kind,
      parentId: _mailMailboxes.parentId,
    })
    .from(_mailMailboxes)
    .where(eq(_mailMailboxes.accountId, accountId));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id as MailboxId,
        name: r.name,
        kind: r.kind as Mailbox["kind"],
        parentId: r.parentId as MailboxId | null,
        role: null,
        counts: null,
        color: null,
      },
    ]),
  );
}

/** The derived columns of these threads (design §1.5): nothing while sorting is off. */
async function rowsOf(
  accountId: string,
  summaries: readonly ThreadSummary[],
): Promise<ReadonlyMap<string, Partial<MailDerivedRow>>> {
  const out = new Map<string, Partial<MailDerivedRow>>();
  if (!sortingEnabled() || summaries.length === 0) return out;
  const ids = summaries.flatMap((s) => s.messages.map((m) => m.id as string));
  const sorts = new Map<string, MailMessageSort>();
  for (const r of await db
    .select()
    .from(_mailMessageSorts)
    .where(
      and(
        eq(_mailMessageSorts.accountId, accountId),
        inArray(_mailMessageSorts.messageId, ids),
      ),
    ))
    sorts.set(r.messageId, r);
  const settings = getConfig(mailBundlesConfig);
  const tree = await labelTree(accountId);
  const parcels = await threadParcelsOf(accountId);
  const trips = await threadTripsOf(accountId);
  const now = new Date();
  for (const s of summaries) {
    out.set(s.id, {
      ...threadDerived(
        s,
        sorts,
        (labels) => threadLabelBundle(labels, tree, settings),
        now,
      ),
      // The parcel its delivery mail belongs to: a column (Deliveries reads
      // a parcel's threads by it), and the Inbox folds it there.
      parcel: parcels.get(s.id) ?? null,
      // The trip its booking or journey mail belongs to: a column (Trips
      // reads a trip's threads by it), and the Inbox folds it there.
      trip: trips.get(s.id) ?? null,
    });
  }
  return out;
}

/**
 * The threads that can pass a residual (`MailRowDeriver.candidates`): a
 * thread is in a built-in bundle, or needs you, only through a SORTED
 * message saying so — so a root conjunct `bundle = X` / `bundle in [X…]`
 * (built-in bundles) or `needsYou = true` names its candidates in
 * `mail_message_sorts`. A thread is still sorting, or could not be sorted,
 * only through a message whose sort says so (stage 1 writes a row for every
 * sortable message it sees), so `sortState` = sorting / failed (Pending)
 * names its candidates too. A bundled label's value (read from the thread's
 * labels, not stored) and every other residual: `null`, any thread may.
 * A `parcel` / `trip` conjunct names the threads the parcel and trip
 * indexes map to its values — the same index the column is read from, so a
 * bundle's threads are answered from the cache, never a provider fill.
 */
async function candidatesOf(
  accountId: string,
  residual: Filter,
): Promise<readonly string[] | null> {
  const named = candidateClause(residual);
  if (named === null) return null;
  // Sorting off: no row has a needs-you, a bundle, a parcel or a trip to pass.
  if (!sortingEnabled()) return [];
  if (named.kind === "parcels" || named.kind === "trips") {
    // The very index `rowsOf` answers the column from: a thread is
    // a candidate exactly when its row reads one of these values.
    const index =
      named.kind === "parcels"
        ? await threadParcelsOf(accountId)
        : await threadTripsOf(accountId);
    const values = new Set(named.values);
    return [...index].filter(([, v]) => values.has(v)).map(([id]) => id);
  }
  const s = _mailMessageSorts;
  if (named.kind === "states") {
    return threadIdsWhere(accountId, inArray(s.state, named.values));
  }
  return threadIdsWhere(
    accountId,
    and(
      eq(s.state, "sorted"),
      named.kind === "needs"
        ? eq(s.needs, true)
        : inArray(s.bundle, named.values),
    )!,
  );
}

async function threadIdsWhere(accountId: string, cond: SQL): Promise<string[]> {
  const s = _mailMessageSorts;
  const rows = await db
    .selectDistinct({ threadId: s.threadId })
    .from(s)
    .where(and(eq(s.accountId, accountId), cond));
  return rows.map((r) => r.threadId);
}

/** Sorting's row deriver: stage 1 on every summary the cache writes, the Bundle / Needs you / Sorting columns on every row. */
export const sortingDeriver = defineMailRowDeriver({
  id: "sorting",
  label: "Sorting",
  reads: {
    tables: [
      _mailMessageSorts,
      _mailGivenSorts,
      // Stage 1 reads it (applyInvites): a sort written again gets back its
      // message's invite (report-1796411329-w7w2hd).
      _mailInvites,
      // The thread → parcel index (`threadParcelsOf`) reads the delivery
      // mails with their senders' trust.
      _mailTrustedSenders,
    ],
    reason:
      "a sort moves only through stage 1 (inside the summary write the cache notifies), stage 2's answers and corrections, which notify the threads they moved (mailCache.derivedChanged); an invite is stored only by the invites job, which notifies the threads whose fact it moved (mailCache.derivedChanged); a thread's parcel moves only with a delivery sort (notified as above), and a trusted sender changes no parcel's grouping; a thread's trip moves only with a booking or journey sort (notified as above)",
  },
  summarized: sortNew,
  rows: rowsOf,
  candidates: candidatesOf,
});
