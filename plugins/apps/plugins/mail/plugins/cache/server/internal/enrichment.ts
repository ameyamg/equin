import { z } from "zod";
import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import type { Filter } from "@plugins/network/plugins/live/plugins/filter/core";
import type {
  ThreadContent,
  ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  MAIL_ROW_ATTACHMENTS_MAX,
  type MailDerivedRow,
  type MailRowAttachment,
  type MailThreadRow,
} from "../../core";
import type { MailSettles } from "./tables";

// Thread enrichment: what the cache derives ONCE from a thread's full
// content and keeps beside its summary. The list reads cheap summaries (no
// MIME tree on Gmail); an enricher reads the content the reader's bodies
// already store (or fetches it, at speculative priority, into that same
// store), derives a small result, and the result is kept per thread for as
// long as the thread holds the same messages. Today: the attachments a row
// names. Later (Parking: "Mail: every message processed once by an AI
// model"): an AI stage registers here too.

/** What one enricher derived for a thread. */
export type MailEnricherResult<T> = {
  data: T;
  /**
   * The query columns this result answers exactly for the thread, where the
   * summary only approximated them. The cache shows the row with them, and a
   * provider-evaluated filter that REQUIRES another value drops the thread
   * (never on a guess: only a result derived from the thread's current
   * messages counts).
   */
  settles?: MailSettles;
};

/**
 * An enricher: derives a result from a thread's full content, once per
 * thread version (its message ids — a flag or label change keeps the result,
 * a reply re-derives it).
 *
 * - `wants(summary, derived)` — whether this thread needs it at all, from its
 *   summary and its derived columns alone (the attachments enricher: only
 *   threads the summary marks as having attachments; Mail sorting's stage 2:
 *   only threads whose `sortState` is still `sorting`) — or, through
 *   `settlesColumns`, because the view it is shown in requires a column it
 *   settles. A thread no enricher wants is never read in full for enrichment.
 * - `derive(content, { accountId, summary })` — the result; may be async.
 *   Run as its own `mail-cache:enricher` entry nested in its caller's: an
 *   open awaits it inside `mail.thread`'s loader, and only a loader entry's
 *   queries count as its reads — what an enricher reads is its own
 *   business, only its stored result reaches a row, so its reads need no
 *   declaring. Its lane stays its caller's.
 *   Thrown: the thread stays pending, and the failure is reported. Slow work
 *   (a model call) is better queued from here than awaited: the run reads one
 *   thread at a time, so a wait here holds every other enricher's rows.
 * - `schema` — the result's data, parsed on every read of the stored row.
 */
export type MailEnricher<T = unknown> = {
  id: string;
  label: string;
  wants: (summary: ThreadSummary, derived: MailDerivedRow) => boolean;
  /**
   * The query columns its results settle. A thread shown in a view whose
   * filter REQUIRES one of them true is wanted whatever `wants` says: the
   * provider's answer for that column is what the view is unsure of (a
   * "With attachments" row Gmail matched on an inline image has no
   * paperclip hint, and is exactly the one to check). A view requiring it
   * false wants nothing more: the provider leaves out every thread it
   * counts as true (`-has:attachment`), and a settled false only confirms it.
   */
  settlesColumns?: readonly (keyof MailSettles)[];
  derive: (
    content: ThreadContent,
    ctx: { accountId: string; summary: ThreadSummary },
  ) => MailEnricherResult<T> | Promise<MailEnricherResult<T>>;
  schema: z.ZodType<T>;
  /**
   * The row columns its result shows: `data` is the thread's current result,
   * or null while it has none (not derived yet, or derived from other
   * messages). The cache lays them over the row; a column two enrichers
   * both answer throws.
   */
  row?(data: T | null): Partial<MailThreadRow>;
};

export function defineMailEnricher<T>(e: MailEnricher<T>): MailEnricher<T> {
  return e;
}

/**
 * The open set of thread enrichers: a plugin contributes
 * `MailEnrichers.Enricher(enricher)`; the cache runs every registered one
 * over the threads it wants, in the background (speculative priority — only
 * while the provider's minute is mostly idle), and stores each result.
 */
export const MailEnrichers = {
  Enricher: defineServerContribution<MailEnricher>("mail.enricher", {
    docLabel: (e) => e.label,
  }),
};

const RowAttachmentSchema = z.object({
  messageId: z.string(),
  partId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
});

const AttachmentsDataSchema = z.object({
  /** Every file the reader lists (not inline), across the thread's messages. */
  count: z.number().int(),
  /** The first {@link MAIL_ROW_ATTACHMENTS_MAX}, oldest message first. */
  files: z.array(RowAttachmentSchema).max(MAIL_ROW_ATTACHMENTS_MAX),
});
export type MailAttachmentsData = z.infer<typeof AttachmentsDataSchema>;

export const ATTACHMENTS_ENRICHER_ID = "attachments";

/** Whether the thread has a file the reader lists (an attachment not inline). */
export function hasFiles(content: ThreadContent): boolean {
  return content.messages.some((m) => m.attachments.some((a) => !a.inline));
}

/**
 * The files a thread's row names: exactly the reader's list (an attachment
 * that is not inline). Wanted only for a thread whose summary says it has
 * attachments — the summary's header guess (Gmail: `multipart/mixed`) is
 * what a thread is enriched to confirm or deny, and it settles
 * `hasAttachment`: a thread with none drops out of a "With attachments"
 * view and loses its paperclip.
 */
export const attachmentsEnricher = defineMailEnricher<MailAttachmentsData>({
  id: ATTACHMENTS_ENRICHER_ID,
  label: "Attachments",
  wants: (s) => s.hasAttachments,
  settlesColumns: ["hasAttachment"],
  derive: (c) => {
    const all: MailRowAttachment[] = c.messages.flatMap((m) =>
      m.attachments
        .filter((a) => !a.inline)
        .map((a) => ({
          messageId: m.id as string,
          partId: a.ref.partId,
          filename: a.filename,
          mimeType: a.mimeType,
          size: a.size,
        })),
    );
    return {
      data: {
        count: all.length,
        files: all.slice(0, MAIL_ROW_ATTACHMENTS_MAX),
      },
      settles: { hasAttachment: all.length > 0 },
    };
  },
  schema: AttachmentsDataSchema,
  row: (d) => ({
    attachments: d?.files ?? [],
    attachmentCount: d?.count ?? 0,
  }),
});

/**
 * Whether `e` is wanted for a thread with `summary` and `derived` columns, shown in a view whose
 * filter requires `required` (`requiredSettles`; `{}` outside a view).
 */
export function enricherWants(
  e: MailEnricher,
  summary: ThreadSummary,
  derived: MailDerivedRow,
  required: MailSettles,
): boolean {
  return (
    e.wants(summary, derived) ||
    (e.settlesColumns ?? []).some((c) => required[c] === true)
  );
}

/** The settled columns a filter requires, by column: `col eq v` / `col ne !v` in every branch. */
export function requiredSettles(filter: Filter | undefined): MailSettles {
  const out: MailSettles = {};
  if (filter === undefined) return out;
  const v = requiredValue(filter, "hasAttachment");
  if (v !== undefined) out.hasAttachment = v;
  return out;
}

/**
 * The boolean value `filter` requires of `column` on every row it admits,
 * or undefined when it admits rows with either. A conjunction requires what
 * any of its parts requires; a disjunction what all its branches agree on.
 */
function requiredValue(filter: Filter, column: string): boolean | undefined {
  if ("and" in filter) {
    for (const f of filter.and) {
      const v = requiredValue(f, column);
      if (v !== undefined) return v;
    }
    return undefined;
  }
  if ("or" in filter) {
    let agreed: boolean | undefined;
    for (const f of filter.or) {
      const v = requiredValue(f, column);
      if (v === undefined || (agreed !== undefined && v !== agreed))
        return undefined;
      agreed = v;
    }
    return agreed;
  }
  const c = filter as { column: string; op: string; operand?: unknown };
  if (c.column !== column || typeof c.operand !== "boolean") return undefined;
  if (c.op === "eq") return c.operand;
  if (c.op === "ne") return !c.operand;
  return undefined;
}
