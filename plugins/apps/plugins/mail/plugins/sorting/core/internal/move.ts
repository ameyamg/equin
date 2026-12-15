import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { MailOpUndoSchema } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { MAIL_BUNDLE_IDS } from "./bundles";
import { mailSortCorrectionIdKind } from "./correction-id";
import {
  MAIL_FACT_LINKS_MAX,
  MailFactLinkSchema,
  MailFactSchema,
} from "./fact";
import { MAIL_SORT_BY, MAIL_SORT_STATES } from "./sort";

// The reader's half of a thread's sort (Mail v2 design §1, "Corrections";
// §4, the cards): which message the thread is sorted by and how, the card
// of its newest fact with the message's own links, and the user's move —
// "Move to another bundle", that one message only — with its undo.

/** Why a thread's sort is not answered: the reader's own refusals (`mail.thread`). */
export const MAIL_THREAD_SORT_REFUSALS = [
  "gone",
  "not-connected",
  "provider-not-chosen",
  "offline-not-cached",
] as const;

export const MailThreadSortSchema = z.object({
  /**
   * The thread's newest received message outside Spam and Trash (held new
   * mail left out, as its row does): the one a move re-sorts. Null: the
   * thread has none (only sent mail or drafts), or sorting is off.
   */
  sort: z
    .object({
      messageId: z.string(),
      state: z.enum(MAIL_SORT_STATES),
      /** Its own built-in bundle (a bundled label is the row's `bundle`, not this). */
      bundle: z.string().nullable(),
      needs: z.boolean().nullable(),
      /** `user`: the user moved it. */
      by: z.enum(MAIL_SORT_BY).nullable(),
    })
    .nullable(),
  /** The newest sorted message's fact, with the links the model picked from that message. Null: none. */
  card: z
    .object({
      messageId: z.string(),
      fact: MailFactSchema,
      links: z.array(MailFactLinkSchema).max(MAIL_FACT_LINKS_MAX),
    })
    .nullable(),
});
export type MailThreadSort = z.infer<typeof MailThreadSortSchema>;

/**
 * One thread's sort as the reader shows it (the sorted chip and the card),
 * by thread id. Re-pushed whenever the Mail cache announces the thread
 * moved (a sort's answer, a move, a sync step).
 */
export const mailThreadSort = liveValue("mail-sorting.thread", {
  schema: MailThreadSortSchema,
  params: ["id"],
  refusals: MAIL_THREAD_SORT_REFUSALS,
});

const SortBeforeSchema = z.object({
  messageId: z.string(),
  state: z.enum(MAIL_SORT_STATES),
  bundle: z.string().nullable(),
  needs: z.boolean().nullable(),
  by: z.enum(MAIL_SORT_BY).nullable(),
  rule: z.string().nullable(),
  sortedAt: z.iso.datetime().nullable(),
});

/**
 * What undoes a move: the sort it rewrote as it was, the correction it
 * recorded, and the label ops that put back the labels it took off.
 */
export const MailSortUndoSchema = z.object({
  accountId: z.string(),
  threadId: z.string(),
  sort: SortBeforeSchema,
  correctionId: mailSortCorrectionIdKind.schema,
  labels: z.array(MailOpUndoSchema).max(100),
});
export type MailSortUndo = z.infer<typeof MailSortUndoSchema>;

/**
 * "Move to another bundle" (the reader's sorted chip): the thread's newest
 * received message sorted by the user into `bundle`, needing the user or
 * not — never overwritten by the model. That message only: the sender's
 * other and future mail stay the model's (the user's call, 2026-12-15).
 * `removeLabels`: the bundled labels that fold the thread (a label's bundle
 * wins over a sort, so moving it means taking them off). Answers what
 * undoes it.
 */
export const moveMailSort = defineEndpoint({
  route: "POST /api/mail/sorting/move",
  body: z.object({
    threadId: z.string().min(1),
    bundle: z.enum(MAIL_BUNDLE_IDS),
    needs: z.boolean(),
    removeLabels: z.array(z.string().min(1)).max(100),
  }),
  response: z.object({ undo: MailSortUndoSchema }),
});

/** Undoes a move: its sort and its labels as they were. */
export const undoMailSortMove = defineEndpoint({
  route: "POST /api/mail/sorting/move/undo",
  body: MailSortUndoSchema,
});

/**
 * "Sort again" (a thread's ⋯ menu): every received message of the thread
 * (held new mail and a sort given with the mail left alone) asked of the
 * model afresh — its sort dropped back to `sorting`, no move kept, and queued at once. The thread reads "sorting…" until the answer.
 * Answers how many messages were queued.
 */
export const resortMailThread = defineEndpoint({
  route: "POST /api/mail/sorting/resort",
  body: z.object({ threadId: z.string().min(1) }),
  response: z.object({ queued: z.number().int().nonnegative() }),
});
