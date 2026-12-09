import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { mailDraftIdKind } from "./id-kinds";

// Drafts and the outbox (design §6, research/2026-11-26-apps-mail-on-demand-cache-provider.md).
// A draft's working copy is the server's `mail_drafts` row: the editor saves
// into it (debounced), a settled job mirrors it to the provider's drafts, and
// Send queues it in the outbox for the undo-send delay.

/** Gmail's limit on one message's size, and so on a draft's files together. */
export const MAIL_ATTACHMENTS_MAX_BYTES = 25 * 1024 * 1024;

/** The most files one draft carries. */
export const MAIL_DRAFT_ATTACHMENTS_MAX = 100;

/**
 * How a draft answers a message: to its sender (`reply`), to the list it came
 * through (`reply-list`), to everyone on it (`reply-all`), or on to someone
 * else (`forward`). A draft answering one switches between them in place
 * (`switchMailDraftKind`).
 */
export const ANSWER_KINDS = [
  "reply",
  "reply-list",
  "reply-all",
  "forward",
] as const;
export type AnswerKind = (typeof ANSWER_KINDS)[number];

/** What a draft is: a new message, or an answer to one. */
export const DRAFT_KINDS = ["new", ...ANSWER_KINDS] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

/**
 * A file the draft sends: one uploaded (`infra/attachments`, linked to the
 * draft so the sweep keeps it) or one of a forwarded message, fetched from
 * the provider when the message is built.
 */
export const DraftAttachmentSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("upload"),
    attachmentId: z.string().uuid(),
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(255),
    size: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("forwarded"),
    threadId: z.string().min(1),
    messageId: z.string().min(1),
    partId: z.string().min(1),
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(255),
    size: z.number().int().nonnegative(),
  }),
]);
export type DraftAttachment = z.infer<typeof DraftAttachmentSchema>;

/**
 * What the person writes: recipient fields as typed (`parseAddressList` reads
 * them), subject, body, files — and whether the account's signature goes under
 * the body (`signature`; the editor shows it as a block of its own, never as
 * body text, and removing it is this message's choice only). A draft saved
 * before the choice existed is signed.
 */
export const DraftContentSchema = z.object({
  to: z.string().max(20_000),
  cc: z.string().max(20_000),
  bcc: z.string().max(20_000),
  subject: z.string().max(998),
  body: z.string().max(2_000_000),
  /**
   * How `body` is written: `document` — Mail's dialect (`MAIL_BODY_DIALECT`:
   * Pages' text format, formatting and all); `text` — plain text, a draft
   * saved before Mail wrote formatting (the editor reads it as plain
   * paragraphs, `plainTextBody`, and saves it back as a document).
   */
  bodyFormat: z.enum(["text", "document"]).default("text"),
  attachments: cappedList(DraftAttachmentSchema, {
    max: MAIL_DRAFT_ATTACHMENTS_MAX,
  }),
  signature: z.boolean().default(true),
});
export type DraftContent = z.infer<typeof DraftContentSchema>;

export const EMPTY_DRAFT_CONTENT: DraftContent = {
  to: "",
  cc: "",
  bcc: "",
  subject: "",
  body: "",
  bodyFormat: "document",
  attachments: [],
  signature: true,
};

/** Nothing written (the signature is not something written): closing it discards it rather than keeping an empty draft. */
export function isDraftEmpty(c: DraftContent): boolean {
  return (
    c.to.trim() === "" &&
    c.cc.trim() === "" &&
    c.bcc.trim() === "" &&
    c.subject.trim() === "" &&
    // A paragraph of spaces is written `\   ` (the line escape that keeps
    // them): spaces alone, still nothing written.
    c.body.replace(/^\\(?=\s)/gm, "").trim() === "" &&
    c.attachments.length === 0
  );
}

/**
 * Where a draft is:
 * - `editing` — being written (its last send may have failed: `sendError`);
 * - `queued` — in the outbox until `sendAt` (Undo takes it back to `editing`);
 * - `sending` — handed to the provider (too late to undo);
 * - `sent` — gone; its message arrives in the thread through the change sync.
 */
export const DRAFT_STATES = ["editing", "queued", "sending", "sent"] as const;
export type DraftState = (typeof DRAFT_STATES)[number];

/** One draft as the editor reads it (`mail.draft`). */
export const MailDraftSchema = z.object({
  id: mailDraftIdKind.schema,
  kind: z.enum(DRAFT_KINDS),
  /** The thread it answers (reply, reply all, forward) or was saved into; null for a new message never saved. */
  threadId: z.string().nullable(),
  /** Who a reply goes to and when they wrote (the reply box's header); null for a new message or a forward. */
  replyingTo: z.object({ name: z.string(), date: z.string() }).nullable(),
  state: z.enum(DRAFT_STATES),
  /**
   * Bumped by every write of its content (a save, a send, a switch): a read
   * older than a write the browser was answered for is one it can tell apart
   * (the outbox pill reads its send's draft through it).
   */
  revision: z.number().int(),
  /** ISO instant the queued send goes at. */
  sendAt: z.string().nullable(),
  /** Why the last send did not go, in words; null when none failed. */
  sendError: z.string().nullable(),
  /** The quote of what a reply answers, a document in Mail's dialect (`quoteOf`: "On …, … wrote:" then the original as one quote), sent under the body; null: none. */
  quote: z.string().nullable(),
  content: DraftContentSchema,
});
export type MailDraft = z.infer<typeof MailDraftSchema>;

/** Why a draft is not answered: `missing` — discarded, sent and cleared, or never started. */
export const MAIL_DRAFT_REFUSALS = ["missing"] as const;

/** One draft, pushed on every change to its row (a save, a send queued or undone, a send landed or failed). */
export const mailDraft = liveValue("mail.draft", {
  schema: MailDraftSchema,
  params: ["id"],
  refusals: MAIL_DRAFT_REFUSALS,
});

/** The most sends one thread's outbox lists (`mail.thread-outbox`). */
export const MAIL_THREAD_OUTBOX_MAX = 20;

/**
 * One send of a thread on its way: queued (Undo still takes it back),
 * sending (handed to the provider), or sent — kept until the thread holds the
 * message it became (`sentMessageId`), so the thread never shows a gap
 * between the send landing and the cache learning of it.
 */
export const ThreadSendSchema = z.object({
  draftId: mailDraftIdKind.schema,
  state: z.enum(["queued", "sending", "sent"]),
  /** The provider's draft message mirroring it, while it is one: the thread shows the send in its place. */
  draftMessageId: z.string().nullable(),
  /** The message the send became (the provider's id, as the thread lists it); null until sent. */
  sentMessageId: z.string().nullable(),
  /** What it says, as plain text (the body as it goes out, without signature or quote). */
  text: z.string(),
});
export type ThreadSend = z.infer<typeof ThreadSendSchema>;

/**
 * A thread's sends in flight, oldest first: every queued or sending draft of
 * the thread, and those sent in the last few minutes (the thread pane drops
 * one once the thread holds its message). Pushed on every change to a draft.
 */
export const mailThreadOutbox = liveValue("mail.thread-outbox", {
  schema: z.object({
    sends: cappedList(ThreadSendSchema, { max: MAIL_THREAD_OUTBOX_MAX }),
  }),
  params: ["threadId"],
});

/**
 * The signature the account's messages go out with, as plain text (`text`
 * null: none set) — what the editor shows under the body. Read from the
 * provider when an editor opens (its settings have no change signal); the
 * message built reads it again, so a signature changed meanwhile is the one
 * sent.
 */
export const mailSignature = liveValue("mail.signature", {
  schema: z.object({ text: z.string().nullable() }),
  load: "snapshot",
});

/** How a draft starts: blank, as an answer to (or forward of) a message, or as the continuation of a draft message a thread holds. */
export const DraftStartSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("new") }),
  z.object({
    kind: z.enum(ANSWER_KINDS),
    threadId: z.string().min(1),
    messageId: z.string().min(1),
  }),
  z.object({
    kind: z.literal("continue"),
    threadId: z.string().min(1),
    messageId: z.string().min(1),
  }),
]);
export type DraftStart = z.infer<typeof DraftStartSchema>;

/**
 * Starts a draft under the browser's id (idempotent: a second call answers
 * the draft as it is). `continue` adopts a draft message the provider holds
 * (made here or elsewhere) — answering the local draft already holding it,
 * whose id may differ from the one sent. Answers the draft as saved.
 */
export const startMailDraft = defineEndpoint({
  route: "POST /api/mail/drafts",
  body: z.object({ id: mailDraftIdKind.schema, start: DraftStartSchema }),
  response: MailDraftSchema,
});

/** Saves the editor's content (409 once it is queued or sent: the editor reopens it with Undo). */
export const saveMailDraft = defineEndpoint({
  route: "PUT /api/mail/drafts/:id",
  body: z.object({ content: DraftContentSchema }),
});

/**
 * Sends: saves `content`, then queues the draft in the outbox for the
 * undo-send delay (Settings → Config, `mail-compose`). A draft with no
 * recipient, an address that is not one, or files over the size limit is
 * refused (400, the reason in words) and stays as it was.
 */
export const sendMailDraft = defineEndpoint({
  route: "POST /api/mail/drafts/:id/send",
  body: z.object({ content: DraftContentSchema }),
  /** `revision`: the draft's as queued — a `mail.draft` read below it predates this send. */
  response: z.object({ sendAt: z.string(), revision: z.number().int() }),
});

/**
 * Switches what a draft answering `messageId` is (Reply ↔ Reply to list ↔
 * Reply all ↔ Forward) in place, from what the editor holds now (`content`):
 * the recipients the old kind filled in give way to the new kind's, the ones
 * the person added stay; the text and uploaded files stay; the quote (a
 * reply's) or forwarded message (a forward's) is the new kind's; the subject
 * follows (`Re:` ↔ `Fwd:`) only while it is the one the old kind wrote, and a
 * forward's files come and go with it. Answers the draft as saved.
 */
export const switchMailDraftKind = defineEndpoint({
  route: "POST /api/mail/drafts/:id/kind",
  body: z.object({
    kind: z.enum(ANSWER_KINDS),
    messageId: z.string().min(1),
    content: DraftContentSchema,
  }),
  response: MailDraftSchema,
});

/** Takes a queued send back to the draft, while it has not gone; `too-late` once it is being sent or sent. */
export const undoSendMailDraft = defineEndpoint({
  route: "POST /api/mail/drafts/:id/undo-send",
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("reopened") }),
    z.object({ kind: z.literal("too-late") }),
  ]),
});

/** Discards a draft: its row goes now, its provider draft is deleted by the mirror job. */
export const discardMailDraft = defineEndpoint({
  route: "DELETE /api/mail/drafts/:id",
});
