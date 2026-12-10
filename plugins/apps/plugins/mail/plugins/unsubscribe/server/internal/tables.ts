import { z } from "zod";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { parsedText } from "@plugins/database/plugins/sql-column/server";
import { idColumn } from "@plugins/ids/server";
import { mailUnsubscribeIdKind, type MailUnsubscribeVia } from "../../core";

// Mail's unsubscribe tables. Keyed by the provider's account id with no
// foreign key (the cache's account row is a cache, dropped and re-made),
// like Mail sorting's. User data: kept in backups. `mail_unsubscribes` is
// left out of worktree forks (machine/): a fork must never make main's
// queued unsubscribes.

/** The ways the server makes itself. */
export const QUEUED_VIAS = [
  "one-click",
  "mailto",
] as const satisfies readonly MailUnsubscribeVia[];

/** Where one request stands: waiting out the undo window, being made, made, given up, or undone. */
export const UNSUBSCRIBE_REQUEST_STATES = [
  "queued",
  "sending",
  "done",
  "failed",
  "undone",
] as const;

/** One unsubscribe asked for: one per click, its sender's latest standing one is what rows show. */
export const _mailUnsubscribes = pgTable(
  "mail_unsubscribes",
  {
    id: idColumn(mailUnsubscribeIdKind),
    accountId: text("account_id").notNull(),
    /** Mail sorting's sender key (`list:<id>` / `from:<address>`). */
    senderKey: text("sender_key").notNull(),
    /** The message whose header it acts on, and its thread. */
    threadId: text("thread_id").notNull(),
    messageId: text("message_id").notNull(),
    /** Made by the server: a `link` is the user's to open, never queued. */
    via: parsedText("via", z.enum(QUEUED_VIAS)).notNull(),
    /** The URI it acts on: the one-click `https:` URL, or the `mailto:` URI. */
    target: text("target").notNull(),
    state: parsedText("state", z.enum(UNSUBSCRIBE_REQUEST_STATES)).notNull(),
    /** When it goes: the end of the undo window. */
    runAt: timestamp("run_at", { withTimezone: true }).notNull(),
    /**
     * The unsubscribe mail's last send (`mailto`): `unknown` from just before
     * the provider call until its answer — a run finding it so looks the mail
     * up and never sends again — `not-sent` when the provider never had it.
     */
    sendAttempt: parsedText("send_attempt", z.enum(["unknown", "not-sent"])),
    doneAt: timestamp("done_at", { withTimezone: true }),
    error: text("error"),
    /**
     * The status the sender's one-click POST answered when it refused it (a
     * 4xx other than 408 / 429: a sender that lists RFC 8058 yet does not
     * serve it — report-1796914641-51d6b9, a 405). Written alone, right after
     * the answer: from then on that URI (`target`, which the row keeps even
     * when the run falls back to the unsubscribe mail) is never POSTed again —
     * a retried run, a new request and the row all take the message's next
     * way (the unsubscribe mail, else their page for the user to open). Keyed
     * by the URI, not the sender: a URI often carries a per-message token, so
     * one refused (an expired token's 404) says nothing of a newer message's.
     */
    oneClickRefused: integer("one_click_refused"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    // One request in flight per sender: two clicks at once (two tabs, two
    // rows of one list) cannot both queue.
    uniqueIndex("mail_unsubscribes_in_flight_idx")
      .on(t.accountId, t.senderKey)
      .where(sql`${t.state} in ('queued', 'sending')`),
    index("mail_unsubscribes_sender_idx").on(
      t.accountId,
      t.senderKey,
      t.createdAt,
    ),
  ],
);

/**
 * Each received message the cache has seen that carries an unsubscribe,
 * with its sender and whether it is still unread — what the rarely-opened
 * hint counts ("you opened 1 of 26"). Written on every summary the cache
 * stores (a read elsewhere reaches it with the next sync step's re-read).
 */
export const _mailSenderOpens = pgTable(
  "mail_sender_opens",
  {
    accountId: text("account_id").notNull(),
    messageId: text("message_id").notNull(),
    senderKey: text("sender_key").notNull(),
    unread: boolean("unread").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.messageId] }),
    index("mail_sender_opens_sender_idx").on(t.accountId, t.senderKey),
  ],
);
