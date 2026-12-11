import { z } from "zod";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import {
  parsedJson,
  parsedText,
} from "@plugins/database/plugins/sql-column/server";
import { idColumn } from "@plugins/ids/server";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import {
  MAIL_FACT_LINKS_MAX,
  MAIL_SORT_BY,
  MAIL_SORT_STATES,
  MailFactLinkSchema,
  MailFactSchema,
  MailGivenFactSchema,
  GivenJourneySchema,
  JourneySchema,
  mailSortCorrectionIdKind,
} from "../../core";
import {
  derivedUpdatedAt,
  deriveUpdatedAt,
} from "@plugins/database/plugins/derived-updated-at/server";

// Mail v2 sorting's tables (design §6). USER DATA, unlike the Mail cache:
// kept in backups and worktree forks, because a sort is paid for once
// (stage 2 spends a full read and a model call on it). Keyed by the
// provider's account id (`mail_accounts.id`) with no foreign key: the cache's
// account row is a cache (dropped and re-made, left out of forks), and these
// must outlive it. One row per received message sorted: ~24 a day on the
// audited account, never backfilled.

/** One received message's sort. */
export const _mailMessageSorts = pgTable(
  "mail_message_sorts",
  {
    accountId: text("account_id").notNull(),
    messageId: text("message_id").notNull(),
    threadId: text("thread_id").notNull(),
    state: parsedText("state", z.enum(MAIL_SORT_STATES)).notNull(),
    /** The built-in bundle (a candidate while `sorting`); null: none yet. */
    bundle: text("bundle"),
    /** Needs you; null while `sorting`. */
    needs: boolean("needs"),
    by: parsedText("by", z.enum(MAIL_SORT_BY)),
    /** The rule that decided: `user`, or a built-in rule's id. */
    rule: text("rule"),
    /** The sender key the sort was made under (`list:<id>` / `from:<address>`). */
    senderKey: text("sender_key"),
    sortedAt: timestamp("sorted_at", { withTimezone: true }),
    // ── stage 2 (the full read and the model, design §1) ──
    /**
     * When stage 2 had the message's body and handed it to the model (the
     * drain job picks queued `sorting` rows, oldest first). Null: not read
     * in full yet.
     */
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    /** Model calls that failed for this message since it was queued. */
    attempts: integer("attempts").notNull().default(0),
    /** Why the last call failed (shown on a `failed` sort, and by the health row). */
    error: text("error"),
    /**
     * What made it `failed`: `call` (Claude Code erred or timed out — tried
     * again when Claude Code turns ready), `output` (its answers were
     * unusable — tried again once what the model is asked changes). Null
     * while not failed.
     */
    failure: parsedText("failure", z.enum(["call", "output"])),
    /** `askFingerprint` when it failed: a later boot asking something else tries it again. */
    failedAsk: text("failed_ask"),
    /** The model id that sorted it (`by: model`). */
    model: text("model"),
    /** The fact's kind (`fact.kind`, kept as a column for Upcoming's SQL). */
    kind: text("kind"),
    fact: parsedJson("fact", MailFactSchema.nullable()),
    /**
     * `invite`: the fact is the message's calendar invite's
     * (`mail_invites`, `applyInvites`) — its times, title, place — never the
     * model's guess, and null while the event was cancelled or a later
     * revision of it came in another message. Null: the model's (or a
     * given) fact.
     */
    factBy: parsedText("fact_by", z.enum(["invite"])),
    /** The card's links, picked from the message's own (never typed by the model). */
    links: parsedJson(
      "links",
      cappedList(MailFactLinkSchema, { max: MAIL_FACT_LINKS_MAX }),
    ),
    /**
     * New mail's hold (design §2): set when the change sync learned the
     * message and stage 1 could not decide it — until then its thread is
     * hidden while it is sorted, past it a message still `held` turns
     * `sorting`. Never null again once set: it also marks the message as
     * new mail, sorted in the sync tier (`mail-sorting.model-new`), never
     * behind old mail.
     */
    heldUntil: timestamp("held_until", { withTimezone: true }),
    /** Until when it needs you (a code until it expires). */
    needsUntil: timestamp("needs_until", { withTimezone: true }),
    /**
     * The journey of the user's own the mail is about (`MailJourney`: a
     * destination and its days), from any sender — what joins people's
     * mail to a trip (`groupTrips`). Null: none, or sorted before trips.
     */
    journey: parsedJson("journey", JourneySchema.nullable()),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.messageId] }),
    index("mail_message_sorts_thread_idx").on(t.accountId, t.threadId),
    index("mail_message_sorts_queue_idx").on(t.state, t.queuedAt),
  ],
);

/** What earlier sorts of a sender taught (written by stage 2; read by stage 1). */
export const _mailSenderMemo = deriveUpdatedAt(
  pgTable(
    "mail_sender_memo",
    {
      accountId: text("account_id").notNull(),
      senderKey: text("sender_key").notNull(),
      bundle: text("bundle"),
      agreeCount: integer("agree_count").notNull().default(0),
      everNeeds: boolean("ever_needs").notNull().default(false),
      everFact: boolean("ever_fact").notNull().default(false),
      updatedAt: derivedUpdatedAt(),
    },
    (t) => [primaryKey({ columns: [t.accountId, t.senderKey] })],
  ),
  {
    touchedBy: {
      accountId: false,
      senderKey: false,
      bundle: true,
      agreeCount: true,
      everNeeds: true,
      everFact: true,
    },
  },
);

/** The user's "Always for this sender" rules (written by the reader's sorted chip, a later step). */
export const _mailSenderRules = pgTable(
  "mail_sender_rules",
  {
    accountId: text("account_id").notNull(),
    senderKey: text("sender_key").notNull(),
    bundle: text("bundle").notNull(),
    needs: boolean("needs").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.senderKey] })],
);

/**
 * Sorts GIVEN with the mail, ahead of it being read (`giveSorts`): how a host
 * with no model — the website's demo, whose fixture writes its mailbox —
 * sorts each message. Stage 1 takes one first, as `by: given`, so nothing
 * there waits for a model call that will never come. The fact's times are
 * days after the message's own day (`MailGivenFact`): a snapshot's time
 * shift moves the message, and the fact moves with it when it is sorted.
 */
export const _mailGivenSorts = pgTable(
  "mail_given_sorts",
  {
    accountId: text("account_id").notNull(),
    messageId: text("message_id").notNull(),
    bundle: text("bundle").notNull(),
    needs: boolean("needs").notNull(),
    fact: parsedJson("fact", MailGivenFactSchema.nullable()),
    /** Its journey, days relative to the message's day; null: none. */
    journey: parsedJson("journey", GivenJourneySchema.nullable()),
    links: parsedJson(
      "links",
      cappedList(MailFactLinkSchema, { max: MAIL_FACT_LINKS_MAX }),
    ).notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.messageId] })],
);

/**
 * The user's corrections ("Move to another bundle", design §1): what a
 * message of a sender was sorted as, and what the user moved it to. User
 * data like the sorts. Each one starts the sender's memo over; they are
 * the model's examples for that sender's domain (design §1, a later step).
 */
export const _mailSortCorrections = pgTable(
  "mail_sort_corrections",
  {
    id: idColumn(mailSortCorrectionIdKind),
    accountId: text("account_id").notNull(),
    messageId: text("message_id").notNull(),
    /** The sender key of the message (null: it had none). */
    senderKey: text("sender_key"),
    /** What it was sorted as (null: not sorted yet). */
    fromBundle: text("from_bundle"),
    fromNeeds: boolean("from_needs"),
    toBundle: text("to_bundle").notNull(),
    toNeeds: boolean("to_needs").notNull(),
    /** "Always for this sender" was asked with it. */
    always: boolean("always").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("mail_sort_corrections_sender_idx").on(t.accountId, t.senderKey),
  ],
);

/**
 * The calendar invites read from received messages' iCalendar attachments
 * (`server/internal/invites.ts`): one per message that carries a usable one.
 * Keyed like the sorts (user data, no foreign key). Per event (`uid` from
 * one `sender_domain`), the
 * latest revision decides which message's sort carries the event fact, or
 * that none does (a cancellation) — `inviteFacts`.
 */
export const _mailInvites = pgTable(
  "mail_invites",
  {
    accountId: text("account_id").notNull(),
    messageId: text("message_id").notNull(),
    /** The From's domain: a UID names an event only within its sender's domain. */
    senderDomain: text("sender_domain").notNull(),
    /** The event's UID; null when the invite gave none (the message is its own event). */
    uid: text("uid"),
    sequence: integer("sequence").notNull(),
    cancelled: boolean("cancelled").notNull(),
    /** The event, as a fact; null when cancelled. */
    fact: parsedJson("fact", MailFactSchema.nullable()),
    /** The message's date: a tie between revisions goes to the newer message. */
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.messageId] }),
    index("mail_invites_uid_idx").on(t.accountId, t.senderDomain, t.uid),
  ],
);

/**
 * Deliveries' Clear: each key of a parcel the user cleared off
 * Deliveries (its order and tracking numbers, its mails' ids —
 * `ParcelDetail.keys`), so it stays cleared whichever of its mails defines
 * it. User data like the sorts; a few a week.
 */
export const _mailParcelClears = pgTable(
  "mail_parcel_clears",
  {
    accountId: text("account_id").notNull(),
    key: text("key").notNull(),
    clearedAt: timestamp("cleared_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.key] })],
);

/**
 * Upcoming's Hide: each message the user hid off Upcoming — apart from Done
 * (the mail stays where it is). User data like the sorts; a few a week.
 */
export const _mailUpcomingHides = pgTable(
  "mail_upcoming_hides",
  {
    accountId: text("account_id").notNull(),
    messageId: text("message_id").notNull(),
    hiddenAt: timestamp("hidden_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.messageId] })],
);

/**
 * The senders the user said are genuine (Deliveries' Sender is genuine): a
 * delivery mail the model marked an impostor (its address not the own domain
 * of the shop or carrier it claims — a carrier's notification domain the
 * model does not know reads the same) is tracked as a parcel when its
 * sender's key (`senderKeyOf`, the sort's `sender_key`) is here. User data
 * like the sorts; a handful.
 */
export const _mailTrustedSenders = pgTable(
  "mail_trusted_senders",
  {
    accountId: text("account_id").notNull(),
    senderKey: text("sender_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.senderKey] })],
);
