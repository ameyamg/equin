import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { defineMailRowDeriver } from "@plugins/apps/plugins/mail/plugins/cache/server";
import type { MailDerivedRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import {
  roleMailboxId,
  type MessageFacts,
  type ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  isSortable,
  senderKeyOf,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  unsubscribeMethods,
  type MailUnsubscribeMethod,
  type MailUnsubscribeOffer,
  type MailUnsubscribeState,
} from "../../core";
import { _mailSenderOpens, _mailUnsubscribes } from "./tables";

const SENT = roleMailboxId("sent");

/** A message someone sent the user (not their own, not a draft). */
function isReceived(m: MessageFacts): boolean {
  return !m.isDraft && !m.mailboxes.includes(SENT);
}

/**
 * The message a thread's unsubscribe acts on: its newest received message
 * outside Spam and Trash (unsubscribing from spam confirms the address to
 * whoever sent it). Null: none.
 */
export function newestReceived(s: ThreadSummary): MessageFacts | null {
  let newest: MessageFacts | null = null;
  for (const m of s.messages) {
    if (!isSortable(m)) continue;
    if (newest === null || m.date > newest.date) newest = m;
  }
  return newest;
}

/** What a thread offers, before the counts and the request are read. */
type Candidate = {
  thread: string;
  senderKey: string;
  senderName: string;
  /** Every way its message offers, best first (never empty). */
  methods: readonly MailUnsubscribeMethod[];
};

/**
 * The one-click URIs (of `urls`) whose sender refused the POST once
 * (`one_click_refused`): never POSTed again — the next way is taken. Keyed
 * by the URI, not the sender: a URI often carries a per-message token, so a
 * refusal of one (an expired token's 404) says nothing of a newer message's.
 */
export async function oneClickRefusedUrls(
  accountId: string,
  urls: readonly string[],
): Promise<ReadonlySet<string>> {
  if (urls.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ target: _mailUnsubscribes.target })
    .from(_mailUnsubscribes)
    .where(
      and(
        eq(_mailUnsubscribes.accountId, accountId),
        eq(_mailUnsubscribes.via, "one-click"),
        inArray(_mailUnsubscribes.target, [...urls]),
        isNotNull(_mailUnsubscribes.oneClickRefused),
      ),
    );
  return new Set(rows.map((r) => r.target));
}

/** The message's one-click URI, if it offers one. */
export function oneClickUrlOf(
  methods: readonly MailUnsubscribeMethod[],
): string | null {
  const m = methods.find((x) => x.via === "one-click");
  return m?.via === "one-click" ? m.url : null;
}

/** The best way left: the first, or past the one-click POST when the sender refused it (a one-click URI is a page too, so one is always left). */
export function bestMethod(
  methods: readonly MailUnsubscribeMethod[],
  skipOneClick: boolean,
): MailUnsubscribeMethod {
  const m = methods.find((x) => !skipOneClick || x.via !== "one-click");
  if (m === undefined)
    throw new Error("unsubscribe: no way left past a refused one-click");
  return m;
}

function candidateOf(s: ThreadSummary): Candidate | null {
  // A thread in Spam or Trash offers nothing, whatever its other messages.
  if (
    s.mailboxes.includes(roleMailboxId("spam")) ||
    s.mailboxes.includes(roleMailboxId("trash"))
  )
    return null;
  const m = newestReceived(s);
  if (m === null) return null;
  const methods = unsubscribeMethods(m.list);
  const senderKey = senderKeyOf(m);
  if (methods.length === 0 || senderKey === null) return null;
  return {
    thread: s.id,
    senderKey,
    senderName: m.from?.name ?? m.from?.address ?? senderKey,
    methods,
  };
}

/** Every received message carrying an unsubscribe, with whether it is unread (the hint's counts). */
async function recordOpens(
  accountId: string,
  summaries: readonly ThreadSummary[],
): Promise<{ othersMoved: boolean } | void> {
  const rows = new Map<string, typeof _mailSenderOpens.$inferInsert>();
  for (const s of summaries)
    for (const m of s.messages) {
      if (!isReceived(m) || m.list.unsubscribe === null) continue;
      const senderKey = senderKeyOf(m);
      if (senderKey === null) continue;
      rows.set(m.id as string, {
        accountId,
        messageId: m.id as string,
        senderKey,
        unread: m.unread,
      });
    }
  if (rows.size === 0) return;
  // Only a real change counts: a message new to the counts, or one whose
  // unread or sender moved (a summary re-written as it was changes nothing).
  const moved = await db
    .insert(_mailSenderOpens)
    .values([...rows.values()])
    .onConflictDoUpdate({
      target: [_mailSenderOpens.accountId, _mailSenderOpens.messageId],
      set: {
        unread: sql`excluded.unread`,
        senderKey: sql`excluded.sender_key`,
      },
      setWhere: sql`${_mailSenderOpens.unread} is distinct from excluded.unread or ${_mailSenderOpens.senderKey} is distinct from excluded.sender_key`,
    })
    .returning({ messageId: _mailSenderOpens.messageId });
  // The counts are per SENDER: every thread of these senders shows them,
  // not only the threads just written.
  return { othersMoved: moved.length > 0 };
}

/** How a stored request reads on a row. */
function stateOf(
  r: Pick<typeof _mailUnsubscribes.$inferSelect, "state">,
): MailUnsubscribeState {
  switch (r.state) {
    case "queued":
    case "sending":
      return "pending";
    case "done":
      return "unsubscribed";
    case "failed":
      return "failed";
    case "undone":
      return "offered";
  }
}

async function rowsOf(
  accountId: string,
  summaries: readonly ThreadSummary[],
): Promise<ReadonlyMap<string, Partial<MailDerivedRow>>> {
  const out = new Map<string, Partial<MailDerivedRow>>();
  const candidates = summaries
    .map(candidateOf)
    .filter((c): c is Candidate => c !== null);
  if (candidates.length === 0) return out;
  const keys = [...new Set(candidates.map((c) => c.senderKey))];
  const counts = new Map<string, { seen: number; opened: number }>();
  for (const r of await db
    .select({
      senderKey: _mailSenderOpens.senderKey,
      seen: sql`count(*)`.mapWith(Number),
      opened:
        sql`count(*) filter (where not ${_mailSenderOpens.unread})`.mapWith(
          Number,
        ),
    })
    .from(_mailSenderOpens)
    .where(
      and(
        eq(_mailSenderOpens.accountId, accountId),
        inArray(_mailSenderOpens.senderKey, keys),
      ),
    )
    .groupBy(_mailSenderOpens.senderKey))
    counts.set(r.senderKey, { seen: r.seen, opened: r.opened });
  // Each sender's latest request (an undone one reads as offered: whatever
  // came before it was asked again and taken back).
  const requests = new Map<string, typeof _mailUnsubscribes.$inferSelect>();
  for (const r of await db
    .selectDistinctOn([_mailUnsubscribes.senderKey])
    .from(_mailUnsubscribes)
    .where(
      and(
        eq(_mailUnsubscribes.accountId, accountId),
        inArray(_mailUnsubscribes.senderKey, keys),
      ),
    )
    .orderBy(_mailUnsubscribes.senderKey, desc(_mailUnsubscribes.createdAt)))
    requests.set(r.senderKey, r);
  const refused = await oneClickRefusedUrls(
    accountId,
    candidates
      .map((c) => oneClickUrlOf(c.methods))
      .filter((u): u is string => u !== null),
  );
  for (const c of candidates) {
    const n = counts.get(c.senderKey) ?? { seen: 0, opened: 0 };
    const r = requests.get(c.senderKey);
    // A sender that refused its own one-click POST offers its next way: the
    // mail, else their page (the row opens it).
    const url = oneClickUrlOf(c.methods);
    const method = bestMethod(c.methods, url !== null && refused.has(url));
    const offer: MailUnsubscribeOffer = {
      via: method.via,
      senderKey: c.senderKey,
      senderName: c.senderName,
      link: method.via === "link" ? method.url : null,
      seen: n.seen,
      opened: n.opened,
      state: r === undefined ? "offered" : stateOf(r),
      requestId: r?.state === "queued" ? r.id : null,
      error: r?.state === "failed" ? r.error : null,
    };
    out.set(c.thread, { unsubscribe: offer });
  }
  return out;
}

/** Unsubscribe's row deriver: the hint's counts on every summary the cache writes, the `unsubscribe` column on every row. */
export const unsubscribeDeriver = defineMailRowDeriver({
  id: "unsubscribe",
  label: "Unsubscribe",
  reads: {
    tables: [_mailUnsubscribes, _mailSenderOpens],
    reason:
      "the opens move only in the summary write (recordOpens answers othersMoved when a sender's counts moved, so the cache re-reads every window); a request moves only through the unsubscribe routes and job, which notify the threads (mailCache.derivedChanged)",
  },
  summarized: recordOpens,
  rows: rowsOf,
});
