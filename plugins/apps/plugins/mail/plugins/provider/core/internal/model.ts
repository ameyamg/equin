import type {
  DraftId,
  ListCursor,
  MailboxId,
  MessageId,
  ThreadId,
  ThreadVersion,
} from "./ids";
import type { MessageReaction } from "./reaction";

/** An address with its display name (null when the header gave none). */
export type Participant = { name: string | null; address: string };

/** A thread row lists at most this many senders. */
export const THREAD_PARTICIPANTS_MAX = 10;

/**
 * One list row. Thread-level facts are the union / any over its messages:
 * `mailboxes` holds every mailbox one of its messages is in, `unread` is true
 * when one of them is unread.
 */
export type ThreadSummary = {
  id: ThreadId;
  /** Moves whenever the thread changes; a cached summary with this version is current. */
  version: ThreadVersion;
  /** The first message's subject. */
  subject: string;
  /** The latest message's snippet. */
  snippet: string;
  /** Senders in order of first message, deduped by address, at most THREAD_PARTICIPANTS_MAX. */
  participants: Participant[];
  /** Every `To` address, in order of first message, deduped, at most THREAD_PARTICIPANTS_MAX. */
  recipients: Participant[];
  /** The latest sent or received message's date (drafts only when the thread holds nothing else). */
  lastMessageAt: Date;
  messageCount: number;
  mailboxes: MailboxId[];
  unread: boolean;
  starred: boolean;
  /**
   * Whether some message carries a file the reader lists — an attachment
   * that is not inline (`AttachmentMeta.inline`: a `cid:` image shown in the
   * body is no attachment). A provider that holds the parts answers it
   * exactly; one whose list read has no MIME tree (Gmail's metadata)
   * approximates it from headers, and the content (`ThreadContent`) is exact.
   * The `hasAttachment` query column is the provider's own test, never this.
   */
  hasAttachments: boolean;
  hasDraft: boolean;
  /**
   * Each message's own facts, oldest first. A query is per message (see
   * MAIL_QUERY_COLUMNS), so whoever re-checks one over a cached thread —
   * `mailboxes`, `unread`, `starred`, `date` — evaluates it per message here,
   * never over the unions above.
   */
  messages: MessageFacts[];
};

/**
 * A message's mailing-list and automation headers, raw as the message carries
 * them (null: absent). What sorting reads before any full read (Mail v2
 * design §1, stage 0): a list mail names itself (`List-Id`), offers an
 * unsubscribe (`List-Unsubscribe`, one-click when `List-Unsubscribe-Post`
 * says `List-Unsubscribe=One-Click`), and a machine's mail says so
 * (`Auto-Submitted`, `Precedence: bulk | list | junk`), and a list you can
 * write to says where (`List-Post`, read by {@link listPostAddress}). A
 * provider whose list read cannot see headers answers {@link NO_LIST_HEADERS}.
 */
export type MessageListHeaders = {
  unsubscribe: string | null;
  unsubscribePost: string | null;
  listId: string | null;
  listPost: string | null;
  autoSubmitted: string | null;
  precedence: string | null;
};

/** A message carrying none of the list headers. */
export const NO_LIST_HEADERS: MessageListHeaders = Object.freeze({
  unsubscribe: null,
  unsubscribePost: null,
  listId: null,
  listPost: null,
  autoSubmitted: null,
  precedence: null,
});

/**
 * What a summary knows of one message: the query columns a cache can
 * re-check exactly, and who sent it with its list headers (what sorting
 * reads per message).
 */
export type MessageFacts = {
  id: MessageId;
  date: Date;
  mailboxes: MailboxId[];
  unread: boolean;
  starred: boolean;
  isDraft: boolean;
  /** The `From` mailbox (null: the header is missing or unparsable). */
  from: Participant | null;
  list: MessageListHeaders;
};

/**
 * One message a list matched, naming its thread. A list answers messages, not
 * threads: a thread's place in a date-ordered list of threads is its latest
 * MATCHING message (the query is per message), and only the message order
 * says where that is — Gmail's `threads.list` orders by a thread's first
 * message, JMAP `collapseThreads` and IMAP `SEARCH` by the matching message.
 */
export type ListedMessage = { thread: ThreadId; message: MessageId };

export type MessageListPage = {
  /** Newest first by the provider's own clock (`MailProviderDefinition.listedAt`). */
  hits: ListedMessage[];
  /** Where the list goes on, or null when the provider has no more. */
  next: ListCursor | null;
};

/** Per id: found, gone (deleted since it was listed), or failed for that id alone. */
export type ThreadSummaryResult =
  | { id: ThreadId; kind: "found"; summary: ThreadSummary }
  | { id: ThreadId; kind: "gone" }
  | { id: ThreadId; kind: "failed"; error: Error };

/** How to fetch one attachment's bytes. */
export type AttachmentRef = {
  messageId: MessageId;
  /** The MIME part (stable across fetches). */
  partId: string;
  /** The provider's fetch handle (Gmail: the attachment id). */
  handle: string;
};

export type AttachmentMeta = {
  ref: AttachmentRef;
  filename: string;
  mimeType: string;
  size: number;
  /** `Content-ID` without its angle brackets, for `cid:` references. */
  contentId: string | null;
  /** Shown in the body (`Content-Disposition: inline` with a Content-ID), not listed. */
  inline: boolean;
};

/**
 * A decoded text part. `unknownCharset` names the charset the part declared
 * when no decoder knows it; the content is then its bytes read as UTF-8 (with
 * replacement characters), and the reader can say so.
 */
export type MessageBody = { content: string; unknownCharset: string | null };

export type MessageContent = {
  id: MessageId;
  from: Participant | null;
  to: Participant[];
  cc: Participant[];
  bcc: Participant[];
  replyTo: Participant[];
  /**
   * The `Sender` header: who sent it on the From's behalf (a mailing list, a
   * sending service); null when the message names none.
   */
  sender: Participant | null;
  /**
   * The list it came through, as a recipient (`List-Post`'s mailto, named by
   * `List-Id`'s phrase: {@link listPostAddress}); null when it names none or
   * says posting is not allowed (`List-Post: NO`).
   */
  listPost: Participant | null;
  /**
   * The domains that signed it (DKIM), first as listed: the ones the
   * receiving server verified when it recorded its check, else the
   * signatures' own (mime's `signingDomains`). What "via <domain>" is read
   * from — a sending service signs as itself (`sendibt3.com`), a list as its
   * host (`googlegroups.com`). Empty: none known.
   */
  signedBy: string[];
  subject: string;
  date: Date;
  /** The `Message-ID` header, angle brackets included, for replies (`In-Reply-To`). */
  rfc822MessageId: string | null;
  inReplyTo: string | null;
  references: string[];
  mailboxes: MailboxId[];
  unread: boolean;
  starred: boolean;
  isDraft: boolean;
  text: MessageBody | null;
  html: MessageBody | null;
  /**
   * The emoji reaction this message is (its reaction part,
   * `REACTION_MIME_TYPE`, read — the part is then not among `attachments`);
   * null for a message that is not one. It reacts to the message its
   * `inReplyTo` names.
   */
  reaction: MessageReaction | null;
  attachments: AttachmentMeta[];
};

export type ThreadContent = {
  id: ThreadId;
  version: ThreadVersion;
  /** Oldest first. */
  messages: MessageContent[];
};

export type ThreadContentResult =
  { kind: "found"; content: ThreadContent } | { kind: "gone" };

/**
 * A message as RFC 5322 bytes, built by the app (task 7's MIME builder) — so
 * every provider takes the same message: Gmail uploads it, IMAP APPENDs it,
 * JMAP imports it as a blob, Outlook sends it as MIME.
 */
export type OutgoingMessage = {
  mime: Uint8Array;
  /** The thread a reply belongs to, or null for a new one. */
  threadId: ThreadId | null;
  /**
   * The `Message-ID` header the bytes carry (angle brackets included). It is
   * what a send whose outcome is unknown is reconciled by (`findMessage`), so
   * the bytes must carry it — asserted by the provider.
   */
  rfc822MessageId: string;
};

export type SavedDraft = {
  draftId: DraftId;
  messageId: MessageId;
  threadId: ThreadId;
};

export type SentMessage = { messageId: MessageId; threadId: ThreadId };

/**
 * Who an address writes as: its send-as identity at the provider — the
 * address, the display name its mail goes out under (null: none set) and the
 * signature it adds (null: none), as the provider holds it.
 */
export type SendIdentity = {
  address: string;
  displayName: string | null;
  signature: { html: string } | { text: string } | null;
};

export type FoundDraft =
  { kind: "found"; draftId: DraftId } | { kind: "absent" };

export type FoundMessage =
  | { kind: "found"; messageId: MessageId; threadId: ThreadId }
  | { kind: "absent" };

/** The `Message-ID` a MIME header block declares, or null. Header names are case-insensitive. */
export function mimeMessageId(mime: Uint8Array): string | null {
  // The header block ends at the first empty line; headers are ASCII.
  const text = new TextDecoder("latin1").decode(mime.subarray(0, 64 * 1024));
  const end = text.search(/\r?\n\r?\n/);
  const head = (end === -1 ? text : text.slice(0, end)).replace(
    /\r?\n[ \t]+/g,
    " ",
  );
  const m = /^message-id:[ \t]*(<[^>\r\n]+>)/im.exec(head);
  return m ? m[1]! : null;
}

/** Throws unless the bytes declare exactly `m.rfc822MessageId`. */
export function assertOutgoingMessageId(m: OutgoingMessage): void {
  const declared = mimeMessageId(m.mime);
  if (declared !== m.rfc822MessageId) {
    throw new Error(
      `mail: the outgoing message says its Message-ID is ${m.rfc822MessageId} but its headers declare ${declared ?? "none"}`,
    );
  }
}

/**
 * The address a list takes posts at, as a recipient: the first `mailto:` of a
 * `List-Post` header (RFC 2369: `<mailto:list@host>`, maybe after other URLs,
 * maybe with a `?subject=`), named by the phrase of `List-Id`
 * (`Equin dev <equin-dev.googlegroups.com>`). Null for none, `NO`, or no mailto.
 */
export function listPostAddress(
  listPost: string | null,
  listId: string | null,
): Participant | null {
  if (listPost === null) return null;
  const m = /<\s*mailto:([^>?\s]+)[^>]*>/i.exec(listPost);
  if (m === null) return null;
  let address: string;
  try {
    address = decodeURIComponent(m[1]!);
  } catch (err) {
    if (err instanceof URIError) return null;
    throw err;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return null;
  const phrase = listId === null ? "" : listId.replace(/<[^>]*>/g, "").trim();
  const name = phrase.replace(/^"(.*)"$/, "$1").trim();
  return { name: name === "" ? null : name, address };
}
