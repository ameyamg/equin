import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nullable } from "@plugins/fields/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { defineEntity } from "@plugins/infra/plugins/entities/server";
import { z } from "zod";
import { parsedText } from "@plugins/database/plugins/sql-column/server";
import { mailAvatarsEntityRef } from "../../core";

// Sender pictures. A CACHE of what Google's People API and the senders'
// BIMI records say, keyed by address and domain — not by Mail's account
// (an address's picture is the same whichever account shows it). Kept in
// worktree forks and backups like any table: the pictures are attachments,
// which fork with it, and re-resolving every sender costs a People sync and
// a DNS read per domain. Small: one row per sender Mail has drawn, one per
// their domain, one per contact address with a photo.

/**
 * One sender address Mail has drawn. `source_url` (server only) is the
 * picture's URL when it was fetched, so a contact whose photo did not change
 * is never fetched again.
 */
const mailAvatarsEntity = defineEntity(
  mailAvatarsEntityRef,
  { sourceUrl: nullable(textField()) },
  {
    primaryKey: "id",
    indexes: (t) => [index("mail_avatars_pending_idx").on(t.checkedAt)],
  },
);
export const _mailAvatars = mailAvatarsEntity.table;

/**
 * One sender domain's BIMI logo, resolved once (`checked_at`; re-read after
 * `BIMI_RECHECK_MS`): its attachment, or null for none (no record, a record
 * with no logo, a logo that would not load or is not a safe SVG).
 */
export const _mailAvatarDomains = pgTable("mail_avatar_domains", {
  domain: text("domain").primaryKey(),
  attachmentId: text("attachment_id"),
  logoUrl: text("logo_url"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
});

/**
 * The People index: every address of the user's contacts and other contacts
 * that has a photo of its own (not Google's lettered default), and that
 * photo's URL. Replaced whole by each contacts sync.
 */
export const _mailAvatarContacts = pgTable("mail_avatar_contacts", {
  address: text("address").primaryKey(),
  photoUrl: text("photo_url").notNull(),
});

/**
 * The People directory: every address of the user's contacts (`saved`) and
 * other contacts (people they wrote to), photo or not, with the person's
 * name — what compose suggests as recipients beside the cached mail.
 * Replaced whole by each contacts sync; a contact's card wins over an other
 * contact's for an address both name.
 */
export const _mailContacts = pgTable("mail_contacts", {
  address: text("address").primaryKey(),
  name: text("name"),
  saved: boolean("saved").notNull(),
});

/** How the contacts sync last ended. */
export const MailAvatarSyncOutcomeSchema = z.enum([
  "synced",
  "needs-consent",
  "checkout-refused",
  "api-disabled",
]);
export type MailAvatarSyncOutcome = z.infer<typeof MailAvatarSyncOutcomeSchema>;

/**
 * The contacts sync's last outcome (one row, `sync` = `contacts`): `synced`,
 * `needs-consent` (the Google connection lacks the contacts scopes — the
 * Accounts pane offers the grant), `checkout-refused` (an agent worktree
 * that central hands no contacts token: auth's checkout access) or
 * `api-disabled` (the People API is turned off in the OAuth client's Google
 * Cloud project — the Accounts health row offers its console link).
 */
export const _mailAvatarSync = pgTable("mail_avatar_sync", {
  sync: text("sync").primaryKey(),
  outcome: parsedText("outcome", MailAvatarSyncOutcomeSchema).notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
});
