import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import {
  liveCollection,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import { factWhen, MailFactSchema, type MailFact } from "./fact";

// Upcoming (Mail v2 design §4): the dated things in the user's sorted mail —
// bookings, invitations, deliveries with an ETA, bills with a due date,
// renewals, deadlines — one row per message whose fact has a date, in date
// order. Local data only: the sorts stage 2 wrote, with the cached thread for
// who sent it and whether it is Done. Never an offer (the prototype leaves
// them out: a date on an ad is not the user's).

/** The fact kinds Upcoming lists (each only when it carries its date). */
export const UPCOMING_KINDS = [
  "event",
  "booking",
  "deadline",
  "bill",
  "renewal",
  "delivery",
] as const;
export type UpcomingKind = (typeof UPCOMING_KINDS)[number];

/** `fact` is one Upcoming lists: a kind of {@link UPCOMING_KINDS} with a date. */
export function isUpcomingFact(
  fact: MailFact,
): fact is Extract<MailFact, { kind: UpcomingKind }> {
  return (
    (UPCOMING_KINDS as readonly string[]).includes(fact.kind) &&
    factWhen(fact) !== null
  );
}

/** What an Upcoming row is called: its fact's title (a delivery: its item). */
export function upcomingTitle(
  fact: Extract<MailFact, { kind: UpcomingKind }>,
): string {
  return fact.kind === "delivery" ? fact.item : fact.title;
}

/**
 * How far back the server keeps a dated row: a day. The view's own rule
 * ("on or after today", in the browser's day) decides what shows; this only
 * bounds the set, so the server needs no clock of the user's day.
 */
export const UPCOMING_PAST_MS = 24 * 60 * 60_000;

/**
 * The dated things in the account Mail serves, soonest first. Served
 * external by `mail/sorting` (its sorts joined in JS with the cached
 * threads), re-read whenever a sort or a thread moves.
 */
export const mailUpcoming = liveCollection("mail.upcoming", {
  fields: {
    title: textField({ label: "Title", primary: true }),
    kind: enumTextField(UPCOMING_KINDS, {
      label: "Kind",
      options: {
        event: { label: "Invitation" },
        booking: { label: "Booking" },
        deadline: { label: "Deadline" },
        bill: { label: "Bill" },
        renewal: { label: "Renewal" },
        delivery: { label: "Delivery" },
      },
    }),
    /** When it happens: a start, a due date, a renewal, an ETA. */
    when: dateField({ label: "Date in mail" }),
    place: nullable(textField({ label: "Place" })),
    /** Who sent it (null: the thread is no longer cached). */
    from: nullable(textField({ label: "From" })),
    /** When the mail came (null: the thread is no longer cached). */
    receivedAt: nullable(dateField({ label: "Received" })),
    /** Taken out of the Inbox (null: the thread is no longer cached). */
    done: nullable(boolField({ label: "Done" })),
  },
  carry: {
    fields: {
      /** The message id. */
      id: textField(),
      threadId: textField(),
      /** A whole day, no time of day (an all-day event; a due date). */
      allDay: boolField(),
      unread: boolField(),
      /** The fact itself (`MailFact`), for the row's amounts and steps. */
      fact: jsonField({ schema: MailFactSchema }),
    },
  },
  id: "id",
  all: {
    orderBy: [["when", "asc"]],
    // ~24 messages sorted a day on the audited account, a few of them dated;
    // only today's and later stay in the set (a day of slack).
    unbounded: {
      reason:
        "the dated things from yesterday on in the user's sorted mail: never backfilled, a few a day",
      budget: 500,
    },
  },
});

/** One dated thing: a row of {@link mailUpcoming}. */
export type MailUpcomingRow =
  typeof mailUpcoming extends LiveRowsCollection<infer R> ? R : never;

/** What a Hide wrote: the message hidden off Upcoming, for its account. */
export const UpcomingHideUndoSchema = z.object({
  accountId: z.string().min(1),
  messageId: z.string().min(1),
});
export type UpcomingHideUndo = z.infer<typeof UpcomingHideUndoSchema>;

/**
 * Hides a row off Upcoming for good (its id: the message id), answered with
 * its undo. Apart from Done: the mail stays where it is.
 */
export const hideMailUpcoming = defineEndpoint({
  route: "POST /api/mail/sorting/upcoming/hide",
  body: z.object({ id: z.string().min(1) }),
  response: z.object({ undo: UpcomingHideUndoSchema }),
});

/** Undoes a Hide: the row is served again. */
export const undoHideMailUpcoming = defineEndpoint({
  route: "POST /api/mail/sorting/upcoming/hide/undo",
  body: UpcomingHideUndoSchema,
});
