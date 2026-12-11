import { and, eq, inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  factNeedsUntil,
  factOfGiven,
  journeyOfGiven,
  MAIL_BUNDLE_IDS,
  type MailBundleId,
  type MailFact,
  type MailFactLink,
  type MailGivenFact,
  type MailGivenJourney,
  type MailJourney,
} from "../../core";
import { _mailGivenSorts } from "./tables";

// Sorts given with the mail (`mail_given_sorts`): for a host with no model to
// ask — the website's demo, whose mailbox is written by its fixture before
// anyone reads it — the fixture says how each message is sorted, and stage 1
// takes that first. Never a stand-in for the model on a host that has one:
// nothing on the computer writes these.

/** One message's given sort: its bundle, whether it needs the user, its fact (times relative to the message's day) and its card's links. */
export type MailGivenSort = {
  messageId: string;
  bundle: MailBundleId;
  needs: boolean;
  fact?: MailGivenFact;
  links?: readonly MailFactLink[];
  /** The journey of the user's own it is about, days relative to the message's day. */
  journey?: MailGivenJourney;
};

/**
 * Records how `sorts` are sorted for `accountId` (the provider's account id),
 * ahead of the cache reading them: each is applied by stage 1 the first time
 * the cache sees its message. Writing one again replaces it.
 */
export async function giveSorts(
  accountId: string,
  sorts: readonly MailGivenSort[],
): Promise<void> {
  if (sorts.length === 0) return;
  for (const s of sorts) {
    if (!(MAIL_BUNDLE_IDS as readonly string[]).includes(s.bundle))
      throw new Error(
        `[mail sorting] given sort of ${s.messageId}: "${s.bundle}" is not a bundle (${MAIL_BUNDLE_IDS.join(", ")})`,
      );
  }
  const g = _mailGivenSorts;
  for (const s of sorts) {
    const row = {
      bundle: s.bundle,
      needs: s.needs,
      fact: s.fact ?? null,
      journey: s.journey ?? null,
      links: [...(s.links ?? [])],
    };
    await db
      .insert(g)
      .values({ accountId, messageId: s.messageId, ...row })
      .onConflictDoUpdate({ target: [g.accountId, g.messageId], set: row });
  }
}

/** A given sort as stage 1 writes it: the fact's times made instants for its message. */
export type ResolvedGivenSort = {
  bundle: string;
  needs: boolean;
  fact: MailFact | null;
  links: MailFactLink[];
  needsUntil: Date | null;
  journey: MailJourney | null;
};

/**
 * The given sorts of these messages, each fact's times on the days after
 * its message's own day in `zone`. Absent: none given (the usual case: on
 * the computer nothing writes them).
 */
export async function givenSortsOf(
  accountId: string,
  messages: readonly { id: string; date: Date }[],
  zone: string,
): Promise<Map<string, ResolvedGivenSort>> {
  const out = new Map<string, ResolvedGivenSort>();
  if (messages.length === 0) return out;
  const dates = new Map(messages.map((m) => [m.id, m.date]));
  const g = _mailGivenSorts;
  const rows = await db
    .select()
    .from(g)
    .where(
      and(eq(g.accountId, accountId), inArray(g.messageId, [...dates.keys()])),
    );
  for (const r of rows) {
    const fact =
      r.fact === null
        ? null
        : factOfGiven(r.fact, dates.get(r.messageId)!, zone);
    out.set(r.messageId, {
      bundle: r.bundle,
      needs: r.needs,
      fact,
      links: r.links,
      // As stage 2: only what needs the user has an end to it.
      needsUntil: r.needs && fact !== null ? factNeedsUntil(fact) : null,
      journey:
        r.journey === null
          ? null
          : journeyOfGiven(r.journey, dates.get(r.messageId)!, zone),
    });
  }
  return out;
}
