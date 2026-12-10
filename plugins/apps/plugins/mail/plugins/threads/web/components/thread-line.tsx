import { useMemo, type ReactNode } from "react";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import {
  mailThreadEnrichment,
  type MailThreadRow,
} from "@plugins/apps/plugins/mail/plugins/cache/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { useItemActionZones } from "@plugins/primitives/plugins/data-view/web";
import { ThreadItemActions, type MailHostProps } from "../slots";
import { labelChips } from "./mail-screen";
import {
  ThreadAvatar,
  ThreadFiles,
  ThreadRow,
  type EnrichmentRead,
  type ThreadRowContext,
} from "./thread-row";

const NO_FIELDS: readonly never[] = [];

/**
 * One thread drawn as the thread list draws it — its avatar, `ThreadRow` and
 * its hover actions (`ThreadItemActions`: Unsubscribe, Lock, Label, ⋯, Done) — for a surface of the Mail screen
 * that shows a few threads of its own inside another list's row (a parcel's
 * mails, `mail/deliveries`): the same row an open bundle shows, opening in
 * the reader beside the list, marked while it is the one open there.
 *
 * `column` is what each of those rows says after its sender (`ThreadRow`'s).
 *
 * It is drawn outside the thread list's DataView, so no DataView reads its
 * Files field for it: it reads the thread's enrichment itself while it is
 * shown (a few rows, each under an open row of another list) — the same
 * read `MAIL_FILES_FIELD` makes, so the Mail cache reads its files first.
 */
export function ThreadLine({
  thread,
  host,
  column,
}: {
  thread: MailThreadRow;
  host: Pick<MailHostProps, "mailboxes" | "openThreadId" | "threadLink">;
  column?: ReactNode;
}): ReactNode {
  const { mailboxes } = host;
  // The thread list's own hover cluster, as a list draws it (no resting slot).
  const zones = useItemActionZones(ThreadItemActions, {
    hasPersistentSlot: false,
    hasPrimarySlot: false,
    editFields: NO_FIELDS,
  });
  const ctx = useMemo(
    (): ThreadRowContext => ({
      labels:
        mailboxes.kind === "ready"
          ? labelChips(mailboxes.mailboxes)
          : new Map(),
      viewLabel: null,
      names: "senders",
      now: new Date(),
    }),
    [mailboxes],
  );
  // As the list's `rowRead` reads it: nothing once enriched.
  const enrichment: EnrichmentRead = useLive(
    mailThreadEnrichment,
    thread.enriched ? null : { threadId: thread.id },
  );
  return (
    <Row
      selected={host.openThreadId === thread.id}
      {...activationProps(host.threadLink(thread.id))}
      // Its file chip is a link of its own, beside the row's (as the list's `bodyControls`).
      bodyControls
      lead={<ThreadAvatar thread={thread} ctx={ctx} />}
      // A row restacked to three lines (the reader open) leads at its top.
      leadAlign="start"
      actions={zones.cluster.revealed?.({ row: thread, hasChildren: false })}
    >
      <ThreadRow
        thread={thread}
        ctx={ctx}
        files={<ThreadFiles thread={thread} read={enrichment} />}
        {...(column === undefined ? {} : { column })}
      />
    </Row>
  );
}
