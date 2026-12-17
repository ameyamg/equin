import { useMemo, type ReactNode } from "react";
import {
  membersRead,
  type DataViewMembersRead,
  type FieldDef,
  type ItemActionsDescriptor,
} from "@plugins/primitives/plugins/data-view/core";
import type { ListRowState } from "@plugins/primitives/plugins/data-view/plugins/list/web";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import { and, clause } from "@plugins/network/plugins/live/plugins/filter/core";
import {
  mailThreads,
  type MailThreadRow,
} from "@plugins/apps/plugins/mail/plugins/cache/core";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { ThreadItemActions, type MailHostProps } from "../slots";
import { MailBulkActions } from "./thread-triage";
import {
  labelChips,
  MAIL_FILES_FIELD,
  ThreadAvatar,
  ThreadRow,
  type ThreadRowContext,
} from "./thread-row";

/**
 * How a thread draws in a list — whichever list: the thread list's own rows
 * (`ThreadsSource`) and the threads under another list's row (a parcel's, a
 * trip's: data-view list's `members`). One setup, so a thread reads the same
 * everywhere: `ThreadRow` with its Files cell, its avatar, its hover triage
 * (`ThreadItemActions`), opening in the reader beside the list.
 */
export interface ThreadRowParts {
  rowKey: (thread: MailThreadRow) => string;
  renderRow: (
    thread: MailThreadRow,
    state: ListRowState<MailThreadRow>,
  ) => ReactNode;
  renderLeading: (thread: MailThreadRow) => ReactNode;
  /** A row's file chip is a link of its own, beside the row's. */
  bodyControls: true;
  /** A row restacked to three lines (the reader open) leads at its top. */
  leadAlign: "start";
  itemActions: ItemActionsDescriptor<MailThreadRow>;
  /** A thread opens in the reader beside the list (⌘-click: a tab). */
  rowActivation: (thread: MailThreadRow) => Activation;
  /** The fields `renderRow` draws (its Files, a `rowRead`). */
  fields: FieldDef<MailThreadRow>[];
}

/** The fields a thread row draws besides the collection's: its files. */
const THREAD_ROW_FIELDS: FieldDef<MailThreadRow>[] = [MAIL_FILES_FIELD];

/**
 * A thread row's parts over a row context. `column`: what a row says in a
 * column of its own after the sender (`ThreadRow`'s — a parcel's step);
 * `undefined` for a row: none.
 */
export function threadRowParts(
  ctx: ThreadRowContext,
  threadLink: (threadId: string) => Activation,
  column?: (thread: MailThreadRow) => ReactNode | undefined,
): ThreadRowParts {
  return {
    rowKey: (t) => t.id,
    renderRow: (t, { cell }) => {
      const said = column?.(t);
      return (
        <ThreadRow
          thread={t}
          ctx={ctx}
          files={cell(MAIL_FILES_FIELD)}
          {...(said === undefined ? {} : { column: said })}
        />
      );
    },
    renderLeading: (t) => <ThreadAvatar thread={t} ctx={ctx} />,
    bodyControls: true,
    leadAlign: "start",
    itemActions: ThreadItemActions,
    rowActivation: (t) => threadLink(t.id),
    fields: THREAD_ROW_FIELDS,
  };
}

/**
 * The threads under another list's row (data-view list's `members`, spread
 * into `listMembers({ ...useThreadMembers(host), read, body })`): each the
 * thread list's own row (`threadRowParts`), its senders named, every label
 * chip drawn. `column`: what each says after its sender (a parcel's step).
 */
export function useThreadMembers(
  host: Pick<MailHostProps, "mailboxes" | "threadLink">,
  column?: (thread: MailThreadRow) => ReactNode | undefined,
): ThreadRowParts {
  const { mailboxes, threadLink } = host;
  const now = useMemo(() => new Date(), []);
  return useMemo(
    () =>
      threadRowParts(
        {
          labels:
            mailboxes.kind === "ready"
              ? labelChips(mailboxes.mailboxes)
              : new Map(),
          viewLabel: null,
          names: "senders",
          now,
        },
        threadLink,
        column,
      ),
    [mailboxes, threadLink, column, now],
  );
}

/**
 * The threads a bundle holds (`parcel = p:<id>`, `trip = t:<id>`), newest
 * first, wherever they are filed — but spam and trash, as a search of all
 * mail leaves them out. Answered from the Mail cache, never a provider fill:
 * a bundle's threads are what made it.
 */
export function bundleThreadsRead(
  column: "parcel" | "trip",
  value: string,
): DataViewMembersRead<MailThreadRow> {
  return membersRead(mailThreads, {
    where: and(
      clause(column, "eq", value),
      clause("mailboxes", "hasNone", [
        roleMailboxId("spam"),
        roleMailboxId("trash"),
      ]),
    ),
  });
}

/**
 * Checkbox selection over threads, its actions (Done, Label, Mark as read,
 * Delete / Restore) in a bar at the foot of the list — the thread list's,
 * and any list whose selectable rows are threads (a parcel's).
 */
export function threadSelection(inTrash: boolean): {
  bulkActions: ReactNode;
  bar: "bottom";
} {
  return { bulkActions: <MailBulkActions inTrash={inTrash} />, bar: "bottom" };
}
