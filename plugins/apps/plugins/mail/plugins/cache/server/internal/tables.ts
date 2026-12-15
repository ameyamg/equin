import { z } from "zod";
import { UnreachableFailureSchema } from "@plugins/packages/plugins/unreachable/core";
import {
  boolean,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { parsedJson } from "@plugins/database/plugins/sql-column/server";
import { externalIdColumn } from "@plugins/ids/server";
import { StoredSummarySchema } from "./stored-summary";
import { StoredContentSchema } from "./stored-content";

/**
 * The query columns an enricher's result settles for its thread: today only
 * `hasAttachment`, the one column a summary approximates (Gmail's metadata
 * has no MIME tree; its `has:attachment` matches inline images too).
 */
export const SettlesSchema = z.object({
  hasAttachment: z.boolean().optional(),
});
export type MailSettles = z.infer<typeof SettlesSchema>;

/** Why the account's last sync step failed: `offline` (the provider unreachable), `not-connected` (needs reconsent) or a `fault`. */
export const SyncFailureSchema = z.object({
  at: z.string(),
  kind: z.enum(["offline", "not-connected", "fault"]),
  message: z.string(),
  /**
   * A `fault` whose cause chain holds a call that never reached its host
   * (`unreachableFailureIn`): that call, so the Email row folds it under the
   * internet cause while this computer is offline. Null otherwise; a row
   * written before the field existed reads null.
   */
  dial: UnreachableFailureSchema.nullable().default(null),
});

// The Mail cache (design §3: research/2026-11-26-apps-mail-on-demand-cache-provider.md).
// A CACHE of the provider's mail, loaded on demand: left out of worktree
// forks, backups and the change feed (the cache announces its own changes
// through the served collections' notify). Every row is keyed by its
// account, deleted with it. A load-order leaf: no other plugin's tables.

/** The connected account (v1: one): its provider, its address, and the change cursor the cached summaries are current at. */
export const _mailAccounts = pgTable("mail_accounts", {
  id: externalIdColumn("id", {
    reason:
      "the provider's own account id (MailProviderDefinition.connectedAccount)",
  }),
  providerId: text("provider_id").notNull(),
  address: text("address").notNull(),
  /** The cursor every cached summary is current at; null before the first read. */
  cursor: text("cursor"),
  /** The last sync step that read the provider's changes through to the end. */
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  /** The last sync step failed (offline, or a fault) since `syncedAt`; null once one succeeds. */
  syncFailure: parsedJson("sync_failure", SyncFailureSchema),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Every mailbox of the account, with the provider's counts. Relisted whole. */
export const _mailMailboxes = pgTable(
  "mail_mailboxes",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => _mailAccounts.id, { onDelete: "cascade" }),
    mailboxId: text("mailbox_id").notNull(),
    name: text("name").notNull(),
    role: text("role"),
    kind: text("kind").notNull(),
    parentId: text("parent_id"),
    threadsTotal: integer("threads_total"),
    threadsUnread: integer("threads_unread"),
    color: parsedJson(
      "color",
      z.object({ text: z.string(), background: z.string() }),
    ),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.mailboxId] })],
);

/** One cached ThreadSummary per thread. */
export const _mailThreads = pgTable(
  "mail_threads",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => _mailAccounts.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull(),
    version: text("version").notNull(),
    summary: parsedJson("summary", StoredSummarySchema).notNull(),
    lastMessageAt: timestamp("last_message_at", {
      withTimezone: true,
    }).notNull(),
    /** Not known to be current (a change cursor reset): re-read before it is trusted. */
    stale: boolean("stale").notNull().default(false),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    /** Last answered in a window: what eviction keeps. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.threadId] }),
    index("mail_threads_last_used_idx").on(t.lastUsedAt),
  ],
);

/**
 * One row per distinct compiled query: its coverage. Every thread with a
 * matching message dated after `floorAt` (all of them when `exhausted`) is a
 * member, as of `verifiedCursor` (null: unverified — a change since may have
 * moved it, the next read revalidates). No coverage yet: `floorAt` null and
 * not exhausted.
 */
export const _mailQueries = pgTable(
  "mail_queries",
  {
    queryId: integer("query_id").primaryKey().generatedAlwaysAsIdentity(),
    accountId: text("account_id")
      .notNull()
      .references(() => _mailAccounts.id, { onDelete: "cascade" }),
    providerQuery: text("provider_query").notNull(),
    /** The canonical filter (encodeFilter), for the cache's own per-message re-check. */
    filter: text("filter"),
    /** Its columns are ones the cache holds exactly per message: membership kept by the cache itself. */
    locallyMaintained: boolean("locally_maintained").notNull(),
    /** Holds a free-text search: evicted after a day instead of thirty. */
    isSearch: boolean("is_search").notNull(),
    floorAt: timestamp("floor_at", { withTimezone: true }),
    exhausted: boolean("exhausted").notNull().default(false),
    verifiedCursor: text("verified_cursor"),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    unique("mail_queries_account_query_uq").on(t.accountId, t.providerQuery),
    index("mail_queries_last_read_idx").on(t.lastReadAt),
  ],
);

/** A query's members, as far as covered: each thread at its latest matching message. */
export const _mailQueryMembers = pgTable(
  "mail_query_members",
  {
    queryId: integer("query_id")
      .notNull()
      .references(() => _mailQueries.queryId, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    threadId: text("thread_id").notNull(),
    /** The thread's latest message matching the query: its place in the window. */
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.queryId, t.threadId] }),
    foreignKey({
      columns: [t.accountId, t.threadId],
      foreignColumns: [_mailThreads.accountId, _mailThreads.threadId],
    }).onDelete("cascade"),
    index("mail_query_members_order_idx").on(
      t.queryId,
      t.at.desc(),
      t.threadId,
    ),
    index("mail_query_members_thread_idx").on(t.accountId, t.threadId),
  ],
);

/**
 * A thread's content (the reader's bodies, design §3): one per cached thread,
 * good while it holds exactly the thread's messages (`ThreadSummary.messages`
 * ids) — a flag or label change moves the thread's version but not a byte of
 * a message, so the reader overlays the summary's per-message facts and never
 * re-fetches for it. Evicted least recently opened first past the byte budget
 * (`MAIL_BODY_BUDGET_BYTES`); deleted with its thread.
 */
export const _mailThreadBodies = pgTable(
  "mail_thread_bodies",
  {
    accountId: text("account_id").notNull(),
    threadId: text("thread_id").notNull(),
    /** The provider's thread version the content was read at. */
    version: text("version").notNull(),
    /** The messages it holds, oldest first: good while the summary lists exactly these. */
    messageIds: text("message_ids").array().notNull(),
    content: parsedJson("content", StoredContentSchema).notNull(),
    /** What it weighs against the byte budget (`contentBytes`). */
    bytes: integer("bytes").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    /** Last opened in the reader; null while only prefetched. Eviction keeps the most recent. */
    openedAt: timestamp("opened_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.threadId] }),
    foreignKey({
      columns: [t.accountId, t.threadId],
      foreignColumns: [_mailThreads.accountId, _mailThreads.threadId],
    }).onDelete("cascade"),
    index("mail_thread_bodies_used_idx").on(
      t.accountId,
      t.openedAt,
      t.fetchedAt,
    ),
  ],
);

/**
 * What an enricher (`MailEnricher`, `enrichment.ts`) derived from a thread's
 * full content: one row per thread and enricher, good while the thread holds
 * exactly `messageIds` (the summary's message ids, oldest first — the same
 * test as a body's, so a flag or label change never re-derives it, a reply
 * does). Small (a few hundred bytes), so it outlives the body it was derived
 * from: a body evicted by the byte budget leaves the thread's derived facts.
 * Deleted with its thread.
 */
export const _mailThreadEnrichments = pgTable(
  "mail_thread_enrichments",
  {
    accountId: text("account_id").notNull(),
    threadId: text("thread_id").notNull(),
    /** The enricher's id (`MailEnricher.id`). */
    enricher: text("enricher").notNull(),
    /** The messages it was derived from, oldest first: a jsonb array, compared to the summary's in SQL. */
    messageIds: parsedJson("message_ids", z.array(z.string())).notNull(),
    /** The enricher's own result, parsed by its schema on read. */
    data: parsedJson("data", z.unknown()).notNull(),
    /**
     * The query columns this result settles for the thread (`MailEnricherResult.settles`):
     * what a provider-evaluated filter over them is corrected by.
     */
    settles: parsedJson("settles", SettlesSchema).notNull(),
    enrichedAt: timestamp("enriched_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.threadId, t.enricher] }),
    foreignKey({
      columns: [t.accountId, t.threadId],
      foreignColumns: [_mailThreads.accountId, _mailThreads.threadId],
    }).onDelete("cascade"),
  ],
);
