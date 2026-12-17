import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { stringListField } from "@plugins/fields/plugins/string-list/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import {
  cappedList,
  cappedRecord,
} from "@plugins/packages/plugins/list-bound/core";
import {
  liveCollection,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import {
  liveBoolean,
  liveInstant,
  liveText,
  type Filterable,
  type FilterOpId,
} from "@plugins/network/plugins/live/plugins/filter/core";
import {
  MAIL_QUERY_OPS,
  THREAD_PARTICIPANTS_MAX,
} from "@plugins/apps/plugins/mail/plugins/provider/core";

const ParticipantSchema = z.object({
  name: z.string().nullable(),
  address: z.string(),
});

/** The files a row names at most (`attachments`); `attachmentCount` says how many there are. */
export const MAIL_ROW_ATTACHMENTS_MAX = 10;

const RowAttachmentSchema = z.object({
  messageId: z.string(),
  partId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
});
/** One file of a thread, as a row names it (opened through the reader's `mailAttachment`). */
export type MailRowAttachment = z.infer<typeof RowAttachmentSchema>;

/**
 * The listed fields are exactly the provider contract's query columns
 * (`MAIL_QUERY_COLUMNS`), so a DataView filter over them is a `MailQuery`
 * as is. Every one is evaluated by the provider (or re-checked per message
 * by the cache), never over these row values: a row shows its thread, the
 * filter asks about its messages.
 */
const MAIL_THREAD_FIELDS = {
  subject: textField({ label: "Subject", primary: true }),
  /** The senders, in order of first message ("Ana, Bo"). */
  from: textField({ label: "From" }),
  /** The recipients (`To`), in order of first message. */
  to: textField({ label: "To" }),
  /**
   * The date the list orders by: the thread's latest message MATCHING the
   * read's filter (the query is per message, so that is where the thread
   * sits in the provider's date order). Read by id (`{ id }` / `{ ids }`),
   * no filter applies: the latest message.
   */
  date: dateField({ label: "Date" }),
  /** Every mailbox one of its messages is in (role ids `role:<role>`). */
  mailboxes: stringListField({ label: "Labels" }),
  unread: boolField({ label: "Unread" }),
  starred: boolField({ label: "Starred" }),
  /**
   * Whether the thread has a file the reader lists. Until the thread is
   * enriched (`enriched`), a hint from headers (Gmail: `multipart/mixed`);
   * once it is, exact. The filter is the provider's own test, corrected by
   * the cache once a thread is known to have none (it drops out of a view
   * that requires one).
   */
  hasAttachment: boolField({ label: "Attachment" }),
  /**
   * The search box: free text in the provider's search syntax, lowered by
   * the DataView's `searchable: ["query"]`. Provider-evaluated, so it holds
   * no value on a row (always null).
   */
  query: nullable(textField({ label: "Search" })),
  // ── Derived columns (Mail v2 sorting, design §1.5; pins) ──
  // Not the provider's: the cache answers them from its own tables (a
  // contributed `MailRowDerivers.Deriver`), so a filter on them is the
  // window's LOCAL RESIDUAL (`MAIL_DERIVED_COLUMNS`), checked per row over
  // the provider part's members. Per THREAD, unlike the provider columns.
  // Null while sorting is off (`mail-sorting.enabled`) or the thread has no
  // received message.
  /**
   * The one bundle the thread sits in: a bundled label's `l:<labelId>`,
   * else the newest sorted message's built-in bundle (`code`, `reading`, …).
   * Null: not sorted yet, or the mail needs you and has no bundle.
   */
  bundle: nullable(textField({ label: "Bundle" })),
  /** The newest sorted message needs you (null: none sorted yet). */
  needsYou: nullable(boolField({ label: "Needs you" })),
  /**
   * `sorting`: the newest received message is not sorted yet (it shows the
   * "sorting…" mark); `failed`: the model could not sort it (it stays in
   * the Inbox, marked so, until it is tried again); `sorted` otherwise.
   */
  sortState: nullable(
    enumTextField(["sorting", "failed", "sorted"] as const, {
      label: "Sorting",
      options: {
        sorting: { label: "Sorting…" },
        failed: { label: "Could not sort" },
        sorted: { label: "Sorted" },
      },
    }),
  ),
  /**
   * The kind of fact the thread's newest message with one carries (`code`,
   * `bill`, `booking`, …: Mail sorting's `MAIL_FACT_KINDS`, an open set the
   * cache only carries). Null: none.
   */
  kind: nullable(textField({ label: "Kind" })),
  /**
   * When that fact happens (an event's or booking's start, a bill's or
   * deadline's due date, a code's expiry, a delivery's ETA). Null: an
   * undated fact, or none.
   */
  when: nullable(dateField({ label: "Date in mail" })),
  /**
   * The user locked the thread: Done is off for it — its own Done and every
   * Done all leave it (`mail/pins`). A lock ends when the thread leaves the
   * Inbox. Null: no pins deriver registered.
   */
  locked: nullable(boolField({ label: "Locked" })),
  /**
   * The user pinned the thread: it keeps its own row in the Inbox, out of
   * its bundle (`mail/pins`). A pin ends when the thread leaves the Inbox.
   * Null: no pins deriver registered.
   */
  pinned: nullable(boolField({ label: "Pinned" })),
  /**
   * The delivery parcel the thread's mail belongs to (Mail sorting's
   * `p:<id>`, merged across threads by order and tracking number). A
   * parcel's threads are read by `parcel = p:<id>`, newest first — answered
   * from the cached threads its deriver names (`MailRowDeriver.candidates`),
   * never a provider fill: they are what made the parcel. Null: none.
   */
  parcel: nullable(textField({ label: "Parcel" })),
  /**
   * The trip the thread's mail belongs to (Mail sorting's `t:<id>`: travel
   * bookings chained by dates and places, and the mail about them), read as
   * `parcel` is (`trip = t:<id>`). Null: none.
   */
  trip: nullable(textField({ label: "Trip" })),
  /**
   * The bundle the thread folds under in the Inbox: its `bundle`, unless it
   * keeps a row of its own there (it needs you, is pinned or locked, is
   * still sorting or could not be sorted, or its bundle does not fold —
   * Direct). Decided by the one registered `MailRowDerivers.Fold` (Mail
   * sorting), answered by the cache after every deriver. Null: its own row.
   */
  fold: nullable(textField({ label: "Folds under" })),
  /**
   * The thread is its fold's HEAD in this window's query: the newest of the
   * query's processed members folding under that value, the one row a
   * folded read answers for the whole value (`foldSummary` on it). Relative
   * to the read's query: null on a read by id, and on a thread with no
   * `fold`.
   */
  foldHead: nullable(boolField({ label: "Fold head" })),
};

/**
 * The columns the cache derives itself rather than asks the provider (Mail
 * v2 design §3): a window's filter is split into the provider part (over
 * `MAIL_QUERY_COLUMNS`, compiled as ever) and the local residual over these,
 * checked per row. A rule mixing both under one `or` has no split, and is
 * refused (`filter-refused`).
 */
export const MAIL_DERIVED_COLUMNS = {
  bundle: liveText(),
  needsYou: liveBoolean(),
  sortState: liveText(),
  kind: liveText(),
  when: liveInstant(),
  locked: liveBoolean(),
  pinned: liveBoolean(),
  parcel: liveText(),
  trip: liveText(),
  fold: liveText(),
  foldHead: liveBoolean(),
} as const satisfies Filterable;

/** The ops each derived column offers (beside `MAIL_QUERY_OPS`). */
export const MAIL_DERIVED_OPS = {
  // `eqCi` / `neCi`: the text filter's "is" / "is not", typed by hand.
  bundle: ["eq", "ne", "in", "notIn", "eqCi", "neCi", "isEmpty", "isNotEmpty"],
  needsYou: ["eq", "ne"],
  sortState: ["eq", "ne", "in", "notIn", "isEmpty", "isNotEmpty"],
  kind: ["eq", "ne", "in", "notIn", "isEmpty", "isNotEmpty"],
  when: ["lt", "lte", "gt", "gte", "isEmpty", "isNotEmpty"],
  locked: ["eq", "ne"],
  pinned: ["eq", "ne"],
  parcel: ["eq", "in", "isEmpty", "isNotEmpty"],
  trip: ["eq", "in", "isEmpty", "isNotEmpty"],
  fold: ["eq", "ne", "in", "notIn", "isEmpty", "isNotEmpty"],
  foldHead: ["eq", "ne"],
} as const satisfies Record<
  keyof typeof MAIL_DERIVED_COLUMNS,
  readonly FilterOpId[]
>;

/** What a deriver answers for one thread: its derived columns. */
export type MailDerivedRow = {
  bundle: string | null;
  needsYou: boolean | null;
  sortState: "sorting" | "failed" | "sorted" | null;
  kind: string | null;
  when: Date | null;
  /**
   * The fact itself (Mail sorting's `MailFact`, parsed by its owner — the
   * cache only carries it, it does not know the kinds). A carried field: not
   * filterable.
   */
  fact: Readonly<Record<string, unknown>> | null;
  locked: boolean | null;
  pinned: boolean | null;
  /**
   * The delivery parcel the thread's mail belongs to (Mail sorting's
   * `p:<id>`, merged across threads by order and tracking number): a column
   * (a parcel's threads), and read by the fold rule — a parcel is its own
   * bundle in the Inbox.
   */
  parcel: string | null;
  /**
   * The trip the thread's mail belongs to (Mail sorting's `t:<id>`: travel
   * bookings chained by dates and places, and the mail about them): a column
   * (a trip's threads), and read by the fold rule — a trip is its own bundle
   * in the Inbox.
   */
  trip: string | null;
  /**
   * The bundle the thread folds under in the Inbox (`MailRowDerivers.Fold`,
   * composed by the cache after every deriver — a deriver never answers it).
   */
  fold: string | null;
  /**
   * Its fold's head in the window's query, and what the head stands for
   * (`MailFoldSummary`): set by the cache while answering a folded window
   * (one naming `foldHead`), null everywhere else.
   */
  foldHead: boolean | null;
  foldSummary: MailFoldSummary | null;
  /**
   * How the thread's sender can be left (Mail's `unsubscribe`'s
   * `MailUnsubscribeOffer`, parsed by its owner — the cache only carries
   * it). A carried field: not filterable.
   */
  unsubscribe: Readonly<Record<string, unknown>> | null;
  /**
   * The thread is held back from every window (never a row, never counted
   * toward a page) until its deriver releases it: Mail sorting's new mail,
   * hidden while it is sorted so it never flashes in the Inbox and then
   * jumps into its bundle (design §2, at most ~45 s). Not a column: a read
   * by id still answers it.
   */
  held: boolean;
};

const MailFoldSummarySchema = z.object({
  /** Its fold's threads among the query's processed members (held ones left out). */
  count: z.number().int(),
  /** How many of them are unread. */
  unread: z.number().int(),
  /**
   * The query has mail the cache has not processed yet (its coverage does not
   * reach the provider's end): older threads of this fold may still come.
   */
  more: z.boolean(),
  /** Who wrote them: each thread's first participant, newest first, at most four, one per address. */
  senders: cappedList(ParticipantSchema, { max: 4 }),
});
/**
 * What a fold head stands for: every processed thread of its value in the
 * read's query — the bundle row's count, unread mark and senders — never the
 * rows a list happens to hold.
 */
export type MailFoldSummary = z.infer<typeof MailFoldSummarySchema>;

const MAIL_THREAD_CARRIED = {
  id: textField(),
  snippet: textField(),
  participants: jsonField({
    schema: cappedList(ParticipantSchema, { max: THREAD_PARTICIPANTS_MAX }),
  }),
  recipients: jsonField({
    schema: cappedList(ParticipantSchema, { max: THREAD_PARTICIPANTS_MAX }),
  }),
  /** The latest sent or received message (drafts only when the thread holds nothing else). */
  lastMessageAt: dateField(),
  messageCount: intField(),
  hasDraft: boolField(),
  /**
   * The thread's files as the reader lists them, the first
   * {@link MAIL_ROW_ATTACHMENTS_MAX} — known once the thread is enriched
   * (empty before, and for a thread without any).
   */
  attachments: jsonField({
    schema: cappedList(RowAttachmentSchema, { max: MAIL_ROW_ATTACHMENTS_MAX }),
  }),
  /** How many files the thread has in all (0 until enriched). */
  attachmentCount: intField(),
  /**
   * The fact of the thread's newest message with one (Mail sorting's
   * `MailFact`: a code, a bill, a booking, …), opaque to the cache: its owner
   * parses it. Null: none, or sorting is off.
   */
  fact: nullable(
    // One fact's fields (a dozen at most, nested money and dates): its
    // owner's schema bounds it, the cache only carries it.
    jsonField({ schema: cappedRecord(z.unknown(), { max: 16 }) }),
  ),
  /**
   * How the thread's sender can be left (Mail's `unsubscribe`: its newest
   * received message's `List-Unsubscribe`, and whether the user already
   * left), opaque to the cache: its owner parses it. Null: no way offered.
   */
  unsubscribe: nullable(
    jsonField({ schema: cappedRecord(z.unknown(), { max: 16 }) }),
  ),
  /** On a fold head (`foldHead`), its whole fold ({@link MailFoldSummary}); null on every other row. */
  foldSummary: nullable(jsonField({ schema: MailFoldSummarySchema })),
  /**
   * Every enricher that wants this thread has a result for its current
   * messages (the cache's thread enrichment). False: a full read of it is
   * still to come, in the background — the row may still gain its files, or
   * lose its paperclip.
   */
  enriched: boolField(),
};

/** How many threads one window of {@link mailThreads} holds at most. */
export const MAIL_THREADS_MAX_LIMIT = 200;

/**
 * Threads per page of {@link mailThreads}: a DataView's first page, the step
 * each scroll grows by, and the Inbox page preloaded on open.
 *
 * Sized to a screen, not beyond. A cold page costs one provider summary per
 * row, and that is nearly all of it (Gmail, real account, 2026-11-26,
 * `gmail/api/scripts/cold-page-probe.ts`: 50 rows → one `messages.list`,
 * 5 units, plus 52 `threads.get` metadata, 2,080 units, of the account's
 * 6,000 a minute). So the page size is what decides how many cold views fit
 * in a minute before the next waits on the quota. A row is 37 px: a 900 px
 * window shows ~22 rows, a 1,300 px one ~33. 25 rows (27 summaries,
 * ~1,085 units) fill a laptop screen. On a taller one the list's tail is on
 * screen, so the DataView reads the next page at once, and the rows past the
 * first screen are read only once they are scrolled to.
 */
const MAIL_THREADS_PAGE = 25;

/**
 * Why a window of {@link mailThreads} is not answered — typed, never an empty
 * list and never a server failure:
 *
 * - `not-connected` — the mail account needs (re)connecting; the UI renders
 *   the provider's connect action in place of the list;
 * - `provider-not-chosen` — several providers' accounts are connected and
 *   none is chosen (Settings → Config → Mail account); the UI draws the
 *   choice in place of the list;
 * - `offline-not-cached` — the provider cannot be reached and the cache does
 *   not cover this window (a covered one still answers offline);
 * - `filter-refused` — the provider cannot run one of the filter's rules (the
 *   message names it), e.g. a saved view naming a label since deleted.
 */
export const MAIL_THREADS_REFUSALS = [
  "not-connected",
  "provider-not-chosen",
  "offline-not-cached",
  "filter-refused",
] as const;
export type MailThreadsRefusal = (typeof MAIL_THREADS_REFUSALS)[number];

/**
 * The mail threads of the connected account, as any DataView view asks for
 * them: a live window, newest first by `date`, filtered by a `MailQuery`,
 * cut on `(date, id)` and read as key-range pages. Served external from the
 * cache (`apps/mail/cache` server): a covered window answers from Postgres,
 * an uncovered one stays loading while the provider fills it.
 */
export const mailThreads = liveCollection("mail.threads", {
  fields: MAIL_THREAD_FIELDS,
  carry: { fields: MAIL_THREAD_CARRIED },
  id: "id",
  sortable: ["date"],
  default: { orderBy: [["date", "desc"]], limit: MAIL_THREADS_PAGE },
  maxLimit: MAIL_THREADS_MAX_LIMIT,
  refusals: MAIL_THREADS_REFUSALS,
  // The provider contract's ops per column: the codec refuses any other, and
  // the threads list's Filter offers only the operators lowering to these.
  filterOps: { ...MAIL_QUERY_OPS, ...MAIL_DERIVED_OPS },
});

/** Where a thread stands in a {@link mailThreads} window: its date, then its id. */
export type MailThreadPlace = { at: Date; id: string };

/**
 * The total order of every {@link mailThreads} window: newest first, then the
 * thread id in code-unit order (Postgres' `collate "C"` over ASCII ids — what
 * the cache's SQL orders and cuts by). Negative when `a` comes first. The one
 * spelling of the order, so nothing that predicts a window re-implements it.
 */
export function compareMailThreadPlaces(
  a: MailThreadPlace,
  b: MailThreadPlace,
): number {
  const d = b.at.getTime() - a.at.getTime();
  if (d !== 0) return d;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** One thread: a row of {@link mailThreads}. */
export type MailThreadRow =
  typeof mailThreads extends LiveRowsCollection<infer R> ? R : never;
