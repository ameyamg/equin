import type { ReactNode } from "react";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { RowIsland } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import {
  Fill,
  fillClasses,
} from "@plugins/primitives/plugins/css/plugins/fill/web";
import { FitRow } from "@plugins/primitives/plugins/css/plugins/fit-row/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  mailThreadEnrichment,
  type MailThreadRow,
} from "@plugins/apps/plugins/mail/plugins/cache/core";
import { rowRead } from "@plugins/primitives/plugins/data-view/web";
import type { FieldDef } from "@plugins/primitives/plugins/data-view/core";
import type { LiveValueTupleRead } from "@plugins/network/plugins/live/web";
import type {
  Mailbox,
  MailboxId,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import { labelColor } from "../../core";
import { mailboxLabel, userLabels } from "../internal/mailboxes";
import { MailFileChip } from "@plugins/apps/plugins/mail/plugins/reader/web";
import { ThreadFactMarks } from "@plugins/apps/plugins/mail/plugins/facts/web";
import { SenderAvatar } from "@plugins/apps/plugins/mail/plugins/avatars/web";
import {
  fullName,
  listTime,
  oneLine,
  shortName,
} from "@plugins/apps/plugins/mail/plugins/shell/core";
import {
  avatarColor,
  initials,
} from "@plugins/apps/plugins/mail/plugins/avatars/core";

const attachIcon = symbol("attach-file");
const pinIcon = symbol("keep");
const lockIcon = symbol("lock");

/** What a row needs besides its thread: the account's mailboxes, and whose names it shows. */
/** How a label reads on a row: its `/` path and colour. */
export interface LabelChipInfo {
  name: string;
  color: string | null;
}

/** Each user label's chip, once per read: its `/` path and its colour. */
export function labelChips(
  all: readonly Mailbox[],
): ReadonlyMap<string, LabelChipInfo> {
  return new Map(
    userLabels(all).map((m) => [
      m.id,
      { name: mailboxLabel(m, all), color: labelColor(m, all) },
    ]),
  );
}

export interface ThreadRowContext {
  /** Each user label's chip by mailbox id (empty while the labels load);
   *  a mailbox not in it (a role, a category) draws no chip. */
  labels: ReadonlyMap<string, LabelChipInfo>;
  /** The label the active view is about: its own chip would say nothing. */
  viewLabel: MailboxId | null;
  /** Sent and Drafts name who it went to ("To Ana"), not who wrote it. */
  names: "senders" | "recipients";
  now: Date;
}

/** The row's lead: the first sender's (or recipient's) picture (mail/avatars), else their initials on their colour. */
export function ThreadAvatar({
  thread,
  ctx,
}: {
  thread: MailThreadRow;
  ctx: ThreadRowContext;
}): ReactNode {
  const people =
    ctx.names === "recipients" ? thread.recipients : thread.participants;
  const who = people[0];
  const key = who === undefined ? "?" : fullName(who);
  const initialsDisc = (
    <Center
      axis="both"
      aria-hidden
      className={cn("size-6 rounded-full text-white", rigidClass())}
      style={{ backgroundColor: avatarColor(key) }}
    >
      {/* The prototype's `.av`: 10px initials. */}
      <span className="text-3xs font-semibold">
        {who === undefined ? "?" : initials(who.name, who.address)}
      </span>
    </Center>
  );
  return (
    <SenderAvatar
      address={who?.address ?? null}
      className={cn("size-6", rigidClass())}
      fallback={initialsDisc}
    />
  );
}

/**
 * One thread, as the prototype's row: who (first names, the message count),
 * the subject then its snippet, the user's labels on it and an attachment
 * mark, the time. Unread threads read in the text colour, bold. Narrow (the
 * reader open beside the list), the three stack.
 */
export function ThreadRow({
  thread,
  ctx,
  files: filesCell,
  column,
}: {
  thread: MailThreadRow;
  ctx: ThreadRowContext;
  /**
   * The row's Files field, drawn by whoever reads it: in the thread list, the
   * DataView's own cell of `MAIL_FILES_FIELD` (`renderRow`'s `cell`, read for
   * the rows on screen); a row drawn outside that list (`ThreadLine`) reads
   * it itself.
   */
  files: ReactNode;
  /**
   * What every row of a short list of threads says in a column of its own,
   * right after the sender, so it reads down the rows (a parcel's mails: the
   * step each told, `mail/deliveries`). It says what the snippet and the
   * thread's own fact would: the row then draws the subject alone, no fact;
   * its labels and files stay.
   */
  column?: ReactNode;
}): ReactNode {
  const fmt = useDateFormatter();
  const people =
    ctx.names === "recipients" ? thread.recipients : thread.participants;
  const who =
    people.length === 0
      ? "(nobody)"
      : people.length === 1
        ? fullName(people[0]!)
        : people.map(shortName).join(", ");
  const labels = threadLabelChips(thread.mailboxes, ctx.labels, ctx.viewLabel);
  const unread = thread.unread;
  // The names and the subject are islands whose presses stay the row's: a
  // name cut short shows its full self on hover (`Text`'s own title).
  const whoLine = (
    <>
      <RowIsland presses="row">
        <Text
          variant="label"
          className={cn(
            unread ? "font-semibold text-foreground" : "text-muted-foreground",
          )}
        >
          {ctx.names === "recipients" ? `To ${who}` : who}
        </Text>
      </RowIsland>
      {thread.messageCount > 1 ? (
        <Text variant="caption" tone="faint" className="tabular-nums">
          {thread.messageCount}
        </Text>
      ) : null}
    </>
  );
  // The subject keeps its words; the snippet after it takes what is left and
  // is cut first, with its own ellipsis in its own faint ink (one truncating
  // span would draw the snippet's ellipsis in the subject's colour). The
  // snippet's cell has no width of its own (`Fill`: basis 0), so a subject
  // too long for the line is the one cut, and the snippet then shows nothing.
  const subjectLine = (
    <Line className={fillClasses("x")}>
      <Text
        variant="label"
        className={cn(
          unread ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {thread.subject === "" ? "(no subject)" : thread.subject}
      </Text>
      {thread.snippet !== "" && column === undefined ? (
        <Fill>
          <Text variant="label" tone="faint">
            {"\u00a0— "}
            {oneLine(thread.snippet)}
          </Text>
        </Fill>
      ) : null}
    </Line>
  );
  const subject = (
    <Line>
      <RowIsland presses="row" className={fillClasses("x")}>
        {subjectLine}
      </RowIsland>
    </Line>
  );
  // The files: the row's Files field (`MAIL_FILES_FIELD`), as handed in.
  const files =
    thread.attachments.length > 0 || thread.hasAttachment ? filesCell : null;
  // Its sort and fact in plain grey before the labels ("sorting…", a code
  // that still works, an amount due, a date, a parcel's steps…): `mail/facts`.
  const fact =
    column !== undefined ? null : thread.sortState === "sorting" ||
      thread.sortState === "failed" ||
      thread.fact !== null ? (
      <ThreadFactMarks fact={thread.fact} sortState={thread.sortState} />
    ) : null;
  const marks =
    fact !== null || labels.length > 0 || files !== null ? (
      <Line className="gap-sm">
        {fact}
        {labels.map((l) => (
          // Its tooltip names a label cut short; a press opens the thread.
          <RowIsland key={l.id} presses="row">
            <LabelChip name={l.name} color={l.color} />
          </RowIsland>
        ))}
        {files}
      </Line>
    ) : null;
  const time = (
    <Text variant="caption" tone="faint" className="tabular-nums">
      {listTime(thread.date, ctx.now, fmt)}
    </Text>
  );
  // Pinned (its own row, out of its bundle) and locked (Done off): a quiet
  // glyph each by the time, faint ink — drawn active (filled), as the
  // hover Lock toggle and the ⋯ menu's Unpin draw them.
  const pin =
    thread.pinned === true ? (
      <RowIsland presses="row">
        <Icon
          icon={pinIcon}
          active
          className="size-3.5 text-faint-foreground"
          aria-label="Pinned"
          title="Pinned: kept out of its bundle"
        />
      </RowIsland>
    ) : null;
  const lock =
    thread.locked === true ? (
      <RowIsland presses="row">
        <Icon
          icon={lockIcon}
          active
          className="size-3.5 text-faint-foreground"
          aria-label="Locked"
          title="Locked: Done is off"
        />
      </RowIsland>
    ) : null;
  return (
    <MailRowGrid
      who={whoLine}
      {...(column === undefined ? {} : { column })}
      subject={subject}
      marks={marks}
      time={
        <>
          {pin}
          {lock}
          {time}
        </>
      }
      data-unread={unread || undefined}
    />
  );
}

/**
 * ONE grid, the prototype's `.row`, shared by a thread's row and a bundle's
 * (`bundle-row.tsx`), so the two line up by construction: one line on a wide
 * list (who in 164px, the subject, the marks, the time in 76px); below 640px
 * (the reader open beside it) the same cells restack — who and the time, the
 * subject under them, the marks under that. A container query moves the
 * cells; each is in the DOM once. A `column` (`ThreadRow`'s) is a 136px track
 * after who; stacked, it is a line of its own under the subject.
 */
export function MailRowGrid({
  who,
  column,
  subject,
  marks,
  marksWideOnly = false,
  time,
  ...rest
}: {
  who: ReactNode;
  column?: ReactNode;
  subject: ReactNode;
  marks: ReactNode;
  /** The marks are drawn on one line only: stacked, their cell is left out. */
  marksWideOnly?: boolean;
  time: ReactNode;
  "data-unread"?: true;
}): ReactNode {
  return (
    <Stack gap="none" className="@container/thread w-full" {...rest}>
      <div
        // eslint-disable-next-line layout/no-adhoc-layout -- the prototype's reflowing row grid: the same cells on one line or stacked by the list's width (a container query), which no flow primitive places
        className={cn(
          "grid items-center gap-x-md @max-[640px]/thread:grid-cols-[minmax(0,1fr)_auto] @max-[640px]/thread:gap-y-px",
          column === undefined
            ? "grid-cols-[10.25rem_minmax(0,1fr)_auto_4.75rem]"
            : "grid-cols-[10.25rem_8.5rem_minmax(0,1fr)_auto_4.75rem]",
        )}
      >
        {/* eslint-disable-next-line layout/no-adhoc-layout -- a cell of the reflowing row grid above */}
        <Line className="gap-xs @max-[640px]/thread:col-start-1 @max-[640px]/thread:row-start-1">
          {who}
        </Line>
        {column === undefined ? null : (
          // eslint-disable-next-line layout/no-adhoc-layout -- a cell of the reflowing row grid above
          <div className="min-w-0 @max-[640px]/thread:col-span-2 @max-[640px]/thread:row-start-3 @max-[640px]/thread:pt-xs">
            {column}
          </div>
        )}
        {/* eslint-disable-next-line layout/no-adhoc-layout -- a cell of the reflowing row grid above */}
        <div className="min-w-0 @max-[640px]/thread:col-span-2 @max-[640px]/thread:row-start-2">
          {subject}
        </div>
        <div
          // eslint-disable-next-line layout/no-adhoc-layout -- a cell of the reflowing row grid above
          className={cn(
            "@max-[640px]/thread:col-span-2 @max-[640px]/thread:empty:hidden @max-[640px]/thread:pt-xs",
            column === undefined
              ? "@max-[640px]/thread:row-start-3"
              : "@max-[640px]/thread:row-start-4",
            marksWideOnly && "@max-[640px]/thread:hidden",
          )}
        >
          {marks}
        </div>
        {/* The time ends the row (`.row` last track), right-aligned. */}
        {/* eslint-disable-next-line layout/no-adhoc-layout -- a cell of the reflowing row grid above */}
        <Line className="gap-xs @max-[640px]/thread:col-start-2 @max-[640px]/thread:row-start-1">
          <Fill />
          {time}
        </Line>
      </div>
    </Stack>
  );
}

/**
 * The row's Files field: once the thread was read in full (its enrichment),
 * the first file's name as the prototype's chip, and how many more. Before
 * that the summary's paperclip alone, dimmed — its files are still to come
 * (and it may turn out to have none: an inline image only).
 *
 * A row still to enrich reads `mail.thread-enrichment` (a `rowRead`: only
 * while it is on screen) — which is how the Mail cache knows the row is on
 * screen, and reads it before the rows that are not. The read says whether
 * it is being read now.
 */
export const MAIL_FILES_FIELD: FieldDef<MailThreadRow> = {
  id: "files",
  label: "Files",
  type: "text",
  value: (t) => t.attachments.map((a) => a.filename).join(", "),
  sortable: false,
  filterable: false,
  groupable: false,
  rowRead: rowRead({
    value: mailThreadEnrichment,
    params: (t: MailThreadRow) => (t.enriched ? null : { threadId: t.id }),
    cell: (t, read) => <ThreadFiles thread={t} read={read} />,
  }),
};

/** A thread's files, as its row shows them (see {@link MAIL_FILES_FIELD}). */
export function ThreadFiles({
  thread,
  read,
}: {
  thread: MailThreadRow;
  read: EnrichmentRead;
}): ReactNode {
  // The parts that take their own presses (the chip's link) or carry a
  // tooltip are islands: of the list's row body, or plain in a table cell.
  const files = thread.attachments;
  // As many chips as the row has room for, then how many more: one line
  // stacked under the subject (the reader open beside the list), the room a
  // chip and its count take on a wide row's one line, where the marks cell
  // sizes to its content. The chip is a real link of its own (a
  // `RowIsland`: the row's body is drawn beside its link, the list's
  // `bodyControls`); the count only carries a tooltip, an island whose
  // presses stay the row's.
  if (files.length > 0) {
    return (
      <FitRow
        total={thread.attachmentCount}
        className="max-w-[13rem] gap-xs @max-[640px]/thread:max-w-none"
        more={(hidden) => (
          <RowIsland presses="row">
            <Text
              variant="caption"
              tone="faint"
              className="tabular-nums"
              title={files
                .slice(thread.attachmentCount - hidden)
                .map((a) => a.filename)
                .join(", ")}
            >
              +{hidden}
            </Text>
          </RowIsland>
        )}
      >
        {files.map((file) => (
          <RowIsland key={`${file.messageId}/${file.partId}`}>
            <MailFileChip threadId={thread.id} attachment={file} />
          </RowIsland>
        ))}
      </FitRow>
    );
  }
  if (!thread.hasAttachment) return null;
  return (
    <RowIsland presses="row">
      <Icon
        icon={attachIcon}
        className={cn(
          "size-3.5 text-faint-foreground",
          !thread.enriched && "opacity-60",
        )}
        aria-label="Has attachments"
        // Pending: its files are read in the background when the provider's
        // minute has room, so it says what is still to come, or that it is
        // being read now.
        title={thread.enriched ? undefined : pendingTitle(read)}
      />
    </RowIsland>
  );
}

export type EnrichmentRead = LiveValueTupleRead<typeof mailThreadEnrichment>;

function pendingTitle(read: EnrichmentRead): string {
  if (read.status === "error") {
    return `Attachment names still to come (${read.error.message})`;
  }
  if (read.status === "ready" && read.data.state === "reading") {
    return "Reading attachment names…";
  }
  return "Attachment names still to come";
}

/** A thread's user labels as chips, in its order (`except`: the view's own label, which would say nothing). */
export function threadLabelChips(
  mailboxes: readonly string[],
  labels: ReadonlyMap<string, LabelChipInfo>,
  except: MailboxId | null = null,
): (LabelChipInfo & { id: string })[] {
  return mailboxes.flatMap((id) => {
    const chip = id === except ? undefined : labels.get(id);
    return chip === undefined ? [] : [{ id, ...chip }];
  });
}

/** A label on a row (and over the reader's thread): its colour as a dot over a wash of it, its `/` path. */
export function LabelChip({
  name,
  color,
}: {
  name: string;
  color: string | null;
}): ReactNode {
  const c = color ?? "var(--muted-foreground)";
  return (
    <Line
      className="h-5 gap-xsm rounded-full px-xsm whitespace-nowrap"
      style={{ background: `color-mix(in srgb, ${c} 16%, transparent)` }}
      title={name}
    >
      <span className="size-1.5 rounded-full" style={{ background: c }} />
      <Text variant="caption" tone="muted">
        {name}
      </Text>
    </Line>
  );
}
