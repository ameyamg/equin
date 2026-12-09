import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";

/** The most people one `mail.contacts` answer names. */
export const MAIL_CONTACTS_MAX = 8;

/** One address of the user's Google People directory: the person's name, and whether they are a saved contact (else someone the user wrote to). */
export const MailContactSchema = z.object({
  address: z.string(),
  name: z.string().nullable(),
  saved: z.boolean(),
});
export type MailContact = z.infer<typeof MailContactSchema>;

/**
 * `mail.contacts` (`{ prefix }`, trimmed and lowercased by the caller): the
 * addresses of the user's Google contacts and other contacts whose address,
 * or a word of whose name, starts with the prefix — saved contacts first,
 * automated addresses left out. Empty while the contacts sync never ran or
 * has no consent (`mail_avatar_sync` says which). Compose's recipient
 * suggestions, beside the cache's `mail.correspondents`.
 */
export const mailContacts = liveValue("mail.contacts", {
  schema: z.object({
    people: cappedList(MailContactSchema, { max: MAIL_CONTACTS_MAX }),
  }),
  params: ["prefix"],
});
