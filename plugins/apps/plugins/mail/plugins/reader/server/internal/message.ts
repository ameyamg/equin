import { parseMimeMessage } from "@plugins/packages/plugins/mime/core";
import {
  mailCache,
  MailThreadUnavailableError,
  type MailThreadRead,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import {
  assertThreadMessageId,
  attachedMessageParent,
  isAttachedMessage,
} from "../../core";
import { readPart } from "./routes";

type ContentMessage = MailThreadRead["content"]["messages"][number];
type Body = ContentMessage["text"];

/**
 * One message as the reader renders it, wherever its bytes came from: a
 * message of the thread (the provider's content) or one attached to another
 * (its part parsed). Its parts are addressed by `partId` under its own id.
 */
export type SourceMessage = {
  id: string;
  from: ContentMessage["from"];
  to: ContentMessage["to"];
  cc: ContentMessage["cc"];
  replyTo: ContentMessage["replyTo"];
  sender: ContentMessage["sender"];
  /** The list it came through, as a recipient (a reply's Reply to list); null: none. */
  listPost: ContentMessage["listPost"];
  signedBy: readonly string[];
  subject: string;
  /** Null for an attached message whose Date header is missing or unreadable. */
  date: Date | null;
  unread: boolean;
  starred: boolean;
  isDraft: boolean;
  mailboxes: readonly string[];
  text: Body;
  html: Body;
  /** The `Message-ID` header (angle brackets included); null: none. */
  rfc822MessageId: string | null;
  /** The `In-Reply-To` header: the message a reaction reacts to. */
  inReplyTo: string | null;
  /** The emoji reaction this message is; null: an ordinary message. */
  reaction: ContentMessage["reaction"];
  attachments: readonly SourcePart[];
};

export type SourcePart = {
  partId: string;
  filename: string;
  mimeType: string;
  size: number;
  /** `Content-ID` without its angle brackets, for `cid:` references. */
  contentId: string | null;
  inline: boolean;
};

/** A message of the thread, as the provider described it. */
export function threadMessage(m: ContentMessage): SourceMessage {
  // An id holding the attached-message separator would be read as one.
  // No flaw: provider ids are opaque strings the reader cannot reshape
  // (Gmail's are hex, the local provider's `msg-<uuid>`), so this one
  // boundary asserts they never collide with the reader's own addressing.
  assertThreadMessageId(m.id);
  return {
    id: m.id,
    from: m.from,
    to: m.to,
    cc: m.cc,
    replyTo: m.replyTo,
    sender: m.sender,
    listPost: m.listPost,
    signedBy: m.signedBy,
    subject: m.subject,
    date: m.date,
    unread: m.unread,
    starred: m.starred,
    isDraft: m.isDraft,
    mailboxes: m.mailboxes,
    text: m.text,
    html: m.html,
    rfc822MessageId: m.rfc822MessageId,
    inReplyTo: m.inReplyTo,
    reaction: m.reaction,
    attachments: m.attachments.map((a) => ({
      partId: a.ref.partId,
      filename: a.filename,
      mimeType: a.mimeType,
      size: a.size,
      contentId: a.contentId,
      inline: a.inline,
    })),
  };
}

/**
 * One message by id: the thread's own (from the Mail cache), or an attached
 * one (`attachedMessageId`) parsed from the part holding it. Throws the
 * cache's `MailThreadUnavailableError` — `gone` when no such message is there.
 */
export async function readMessage(
  threadId: string,
  messageId: string,
): Promise<SourceMessage> {
  const parent = attachedMessageParent(messageId);
  if (parent === null) {
    const read = await mailCache.thread(threadId);
    const m = read.content.messages.find((x) => x.id === messageId);
    if (m === undefined) {
      throw new MailThreadUnavailableError(
        "gone",
        `No message ${messageId} in thread ${threadId}`,
      );
    }
    return threadMessage(m);
  }
  const holder = await readPart(threadId, parent.messageId, parent.partId);
  if (
    !isAttachedMessage({ mimeType: holder.mime, filename: holder.filename })
  ) {
    throw new MailThreadUnavailableError(
      "gone",
      `Part ${parent.partId} of message ${parent.messageId} is not a message`,
    );
  }
  const p = parseMimeMessage(holder.bytes);
  return {
    id: messageId,
    from: p.from,
    to: p.to,
    cc: p.cc,
    replyTo: p.replyTo,
    sender: p.sender,
    // An attached message is read, never answered.
    listPost: null,
    signedBy: p.signedBy,
    subject: p.subject,
    date: p.date,
    unread: false,
    starred: false,
    isDraft: false,
    mailboxes: [],
    text: p.text,
    html: p.html,
    // An attached message is read alone: nothing is folded onto it.
    rfc822MessageId: null,
    inReplyTo: null,
    reaction: null,
    attachments: p.attachments.map((a, i) => ({
      partId: String(i),
      filename: a.filename,
      mimeType: a.mimeType,
      size: a.bytes.byteLength,
      contentId: a.contentId,
      inline: a.inline,
    })),
  };
}
