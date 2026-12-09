import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";

/** The most people one `mail.correspondents` answer names. */
export const MAIL_CORRESPONDENTS_MAX = 8;

/**
 * One person the account's cached mail names: their address, the name the
 * newest mail gives them, how many threads name them, and in how many of
 * those the account sent a message.
 */
export const MailCorrespondentSchema = z.object({
  address: z.string(),
  name: z.string().nullable(),
  written: z.number().int().nonnegative(),
  threads: z.number().int().nonnegative(),
});
export type MailCorrespondent = z.infer<typeof MailCorrespondentSchema>;

/**
 * - `none` — the cache holds no account yet;
 * - `people` — the matches: the people the account wrote to first, then
 *   the most threads, then the most recent.
 */
export const MailCorrespondentsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("people"),
    people: cappedList(MailCorrespondentSchema, {
      max: MAIL_CORRESPONDENTS_MAX,
    }),
  }),
]);
export type MailCorrespondents = z.infer<typeof MailCorrespondentsSchema>;

/** A typed prefix as the value is asked with: trimmed and lowercased, so one question has one tuple. */
export const correspondentPrefix = (typed: string): string =>
  typed.trim().toLowerCase();

/**
 * `mail.correspondents` (`{ prefix }`, {@link correspondentPrefix}): the
 * people the account's cached threads name — senders and recipients, the
 * account's own address left out — whose address, or a word of whose name,
 * starts with the prefix. What compose's recipient fields suggest. Answered
 * from Postgres alone (the cached summaries), so it suggests from the mail
 * Mail has listed, not the whole mailbox; re-read on every thread change.
 */
export const mailCorrespondents = liveValue("mail.correspondents", {
  schema: MailCorrespondentsSchema,
  params: ["prefix"],
});
