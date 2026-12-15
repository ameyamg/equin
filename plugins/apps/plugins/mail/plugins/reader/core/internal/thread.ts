import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import {
  cappedList,
  wholeList,
} from "@plugins/packages/plugins/list-bound/core";

const ParticipantSchema = z.object({
  name: z.string().nullable(),
  address: z.string(),
});

const AddressListSchema = wholeList(ParticipantSchema, {
  reason: "one message's own address header, as the sender wrote it",
});

/** One attachment of a message (opened through `mailAttachment` by thread, message and part). */
export const ReaderAttachmentSchema = z.object({
  partId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
  /** Shown in the body (a `cid:` image), not listed with the files. */
  inline: z.boolean(),
});
export type ReaderAttachment = z.infer<typeof ReaderAttachmentSchema>;

/**
 * What an inline part (a `cid:` image) is written as in a rendered body: a
 * token, never a route — the page resolves it over its own transport (a
 * URL on a server a URL reaches, the part's bytes as a `data:` URL on an
 * in-browser one, which no URL reaches). Index into `inlineImages`.
 */
export function inlineImageToken(index: number): string {
  return `mail-inline:${index}`;
}

/** One inline part a rendered body shows, signed for the inline-part route. */
export const ReaderInlineImageSchema = z.object({
  partId: z.string(),
  /** The server's signature over thread, message and part (`mailInlinePart`'s `:sig`). */
  sig: z.string(),
});
export type ReaderInlineImage = z.infer<typeof ReaderInlineImageSchema>;

/**
 * One emoji reaction to a message: a reaction message of the thread (Gmail's
 * email reactions), folded onto the message it replies to.
 */
export const ReaderReactionSchema = z.object({
  emoji: z.string(),
  from: ParticipantSchema.nullable(),
  /** ISO instant the reaction was sent. */
  date: z.string(),
});
export type ReaderReaction = z.infer<typeof ReaderReactionSchema>;

/** One message as the reader draws it. */
export const ReaderMessageSchema = z.object({
  id: z.string(),
  from: ParticipantSchema.nullable(),
  to: AddressListSchema,
  cc: AddressListSchema,
  replyTo: AddressListSchema,
  /** The `Sender` header: who sent it for the From (a list, a sending service); null: none. */
  sender: ParticipantSchema.nullable(),
  /** The list it came through, as a recipient (`List-Post`): what Reply to list writes to; null: none. */
  listPost: ParticipantSchema.nullable(),
  /** The domains that signed it (DKIM), first as listed — what "via" is read from. */
  signedBy: wholeList(z.string(), {
    reason: "the DKIM signatures of one message: one or two",
  }),
  subject: z.string(),
  /** The `Message-ID` header, angle brackets included; null: none (what a link to the email in Gmail is made from). */
  rfc822MessageId: z.string().nullable(),
  /** ISO instant; null for an attached message that names no (readable) date. */
  date: z.string().nullable(),
  unread: z.boolean(),
  starred: z.boolean(),
  isDraft: z.boolean(),
  mailboxes: wholeList(z.string(), {
    reason: "the mailboxes one message is in: a handful of labels",
  }),
  /** One line of the message's text, for a folded message. */
  preview: z.string(),
  /** The plain-text body (shown when there is no HTML one). */
  text: z.string().nullable(),
  /**
   * The HTML body made safe to frame (`server/internal/render.ts`): remote
   * images through the image proxy, `cid:` images as `inlineImageToken`s the
   * page resolves, links opening a new tab, refreshes and stylesheet links
   * cut. The page frames it under its own policy (no request but those
   * routes).
   */
  html: z.string().nullable(),
  /**
   * Where the quoted history the shown body ends with begins — an index into
   * `html` when there is one, else into `text` — which the reader folds
   * behind "…". Null: none, or nothing but history.
   */
  historyAt: z.number().int().nullable(),
  /**
   * Whether `html` paints colours of its own (a `<style>` sheet, a colour or
   * background attribute or inline style): drawn on a white page, as it was
   * written for. One that does not (a message typed in a mail client) is
   * drawn in the app's theme. False with no `html`.
   */
  paintsOwnColours: z.boolean(),
  /** The inline parts `html` shows, by `inlineImageToken` index. */
  inlineImages: wholeList(ReaderInlineImageSchema, {
    reason: "the inline images of one message's body, as its parts list them",
  }),
  /** A charset no decoder knows: the body is its bytes read as UTF-8, the reader says so. */
  unknownCharset: z.string().nullable(),
  attachments: wholeList(ReaderAttachmentSchema, {
    reason: "one message's attachments, as the provider lists them",
  }),
  /**
   * The emoji reactions to it, oldest first: each a reaction message of the
   * thread, drawn here instead of as a message of its own. Empty for a
   * message read alone (`mailMessage`).
   */
  reactions: wholeList(ReaderReactionSchema, {
    reason:
      "reaction messages of one thread, itself capped at READER_MESSAGES_MAX",
  }),
});
export type ReaderMessage = z.infer<typeof ReaderMessageSchema>;

/** The most messages one thread holds (Gmail caps a conversation at 100). */
export const READER_MESSAGES_MAX = 500;

export const ReaderThreadSchema = z.object({
  id: z.string(),
  subject: z.string(),
  /** Every mailbox one of its messages is in (role ids `role:<role>`). */
  mailboxes: wholeList(z.string(), {
    reason: "the mailboxes one thread is in: a handful of labels",
  }),
  unread: z.boolean(),
  /** Oldest first. */
  messages: cappedList(ReaderMessageSchema, { max: READER_MESSAGES_MAX }),
});
export type ReaderThread = z.infer<typeof ReaderThreadSchema>;

/**
 * Why a thread is not answered — typed, never a server failure:
 * `gone` (deleted, or no such thread), `not-connected` (render the provider's
 * connect action), `provider-not-chosen` (several connected: draw the
 * choice), `offline-not-cached` (no current body cached and the
 * provider cannot be reached).
 */
export const MAIL_THREAD_REFUSALS = [
  "gone",
  "not-connected",
  "provider-not-chosen",
  "offline-not-cached",
] as const;
export type MailThreadRefusal = (typeof MAIL_THREAD_REFUSALS)[number];

/**
 * One thread as the reader opens it (design §4): from the cache's stored
 * body while it holds the thread's messages, else fetched from the provider
 * (the read stays loading meanwhile). Re-pushed when the change sync moves
 * the thread (read elsewhere, relabelled, a reply). Opening marks nothing read.
 */
export const mailThread = liveValue("mail.thread", {
  schema: ReaderThreadSchema,
  params: ["id"],
  refusals: MAIL_THREAD_REFUSALS,
});

/**
 * One message as the reader draws it, by thread and message id — a message
 * of the thread, or one attached to another (`attachedMessageId`: a
 * forwarded mail, read from its part's bytes). What the attachment pane
 * reads: the file it shows, and an attached message whole. Re-pushed when
 * the cache learns the thread moved.
 */
export const mailMessage = liveValue("mail.message", {
  schema: ReaderMessageSchema,
  params: ["threadId", "messageId"],
  refusals: MAIL_THREAD_REFUSALS,
});

/** The most inline images one message's body shows, read at once. */
export const MAIL_INLINE_IMAGES_MAX = 100;

/**
 * One message's inline images (its `cid:` parts) as `data:` URLs, in
 * `inlineImages` order — for a reader whose server no URL reaches (an
 * in-browser one, the website's demo): the body's frame is an opaque origin
 * that loads by URL, and a route would load from the PAGE's server. A reader
 * on the page's own server loads them through `mailInlinePart` instead.
 * Immutable: a message's parts never change.
 */
export const mailInlineImages = liveValue("mail.inline-images", {
  schema: z.object({
    srcs: cappedList(z.string(), { max: MAIL_INLINE_IMAGES_MAX }),
  }),
  params: ["threadId", "messageId"],
  refusals: MAIL_THREAD_REFUSALS,
});
