import { z } from "zod";
import {
  messageId,
  threadIdKind,
  threadVersion,
  type MailboxId,
  type ThreadContent,
} from "@plugins/apps/plugins/mail/plugins/provider/core";

// A ThreadContent as the cache stores it in jsonb (`mail_thread_bodies`):
// dates as ISO text, every other field as the contract has it. A load-order
// leaf (tables.ts reads it).

/**
 * The stored content's schema version. A body stored by an older one lacks
 * what the contract added since (2: each message's `Sender` header and its
 * DKIM signing domains — the reader's "via <domain>"; 3: the list it came
 * through, `List-Post` — a reply's Reply to list; 4: the emoji reaction a
 * message is, its part no longer listed as a file; 5: Gmail bodies read as
 * the UTF-8 Gmail transcodes them to, no longer decoded again in the part's
 * declared charset — a Latin-1 mail's accents stored garbled before), so it does not answer
 * an open: the thread is fetched again then (`storedContentCurrent`), as for a
 * reply landed since. Its missing fields load as none meanwhile (an
 * enricher may still read it: no enricher needs them).
 */
export const CONTENT_SCHEMA = 5;

const ParticipantSchema = z.object({
  name: z.string().nullable(),
  address: z.string(),
});

const BodySchema = z
  .object({ content: z.string(), unknownCharset: z.string().nullable() })
  .nullable();

export const StoredContentSchema = z.object({
  /** {@link CONTENT_SCHEMA} when stored; absent on content stored before versions (1). */
  schema: z.number().int().default(1),
  id: z.string(),
  version: z.string(),
  messages: z.array(
    z.object({
      id: z.string(),
      from: ParticipantSchema.nullable(),
      to: z.array(ParticipantSchema),
      cc: z.array(ParticipantSchema),
      bcc: z.array(ParticipantSchema),
      replyTo: z.array(ParticipantSchema),
      sender: ParticipantSchema.nullable().default(null),
      /** Absent on content stored before `List-Post` was read. */
      listPost: ParticipantSchema.nullable().default(null),
      signedBy: z.array(z.string()).default([]),
      subject: z.string(),
      date: z.iso.datetime(),
      rfc822MessageId: z.string().nullable(),
      inReplyTo: z.string().nullable(),
      references: z.array(z.string()),
      mailboxes: z.array(z.string()),
      unread: z.boolean(),
      starred: z.boolean(),
      isDraft: z.boolean(),
      text: BodySchema,
      html: BodySchema,
      /** Absent on content stored before reactions were read (4). */
      reaction: z.object({ emoji: z.string() }).nullable().default(null),
      attachments: z.array(
        z.object({
          ref: z.object({
            messageId: z.string(),
            partId: z.string(),
            handle: z.string(),
          }),
          filename: z.string(),
          mimeType: z.string(),
          size: z.number(),
          contentId: z.string().nullable(),
          inline: z.boolean(),
        }),
      ),
    }),
  ),
});
export type StoredContent = z.infer<typeof StoredContentSchema>;

export function storeContent(c: ThreadContent): StoredContent {
  return {
    ...c,
    schema: CONTENT_SCHEMA,
    messages: c.messages.map((m) => ({ ...m, date: m.date.toISOString() })),
  };
}

/** Whether stored content was stored by this schema (it holds every field the contract has). */
export function storedContentCurrent(c: { schema: number }): boolean {
  return c.schema >= CONTENT_SCHEMA;
}

export function loadContent(c: StoredContent): ThreadContent {
  return {
    id: threadIdKind.key(c.id),
    version: threadVersion(c.version),
    messages: c.messages.map((m) => ({
      ...m,
      id: messageId(m.id),
      date: new Date(m.date),
      mailboxes: m.mailboxes as MailboxId[],
      attachments: m.attachments.map((a) => ({
        ...a,
        ref: { ...a.ref, messageId: messageId(a.ref.messageId) },
      })),
    })),
  };
}

/**
 * What a stored body weighs against the byte budget: its text and HTML
 * (UTF-16 code units ≈ bytes for the mostly-ASCII mail is), the rest
 * negligible beside them.
 */
export function contentBytes(c: ThreadContent): number {
  let n = 0;
  for (const m of c.messages) {
    n += (m.text?.content.length ?? 0) + (m.html?.content.length ?? 0) + 512;
  }
  return n;
}
