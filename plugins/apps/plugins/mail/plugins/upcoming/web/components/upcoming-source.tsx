import { useMemo, type ReactNode } from "react";
import {
  fieldOverrides,
  type DataViewSourceProps,
} from "@plugins/primitives/plugins/data-view/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  mailUpcoming,
  type MailUpcomingRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { SortedMailCoverage } from "@plugins/apps/plugins/mail/plugins/sorting/web";
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { UpcomingDateTile, UpcomingRow } from "./upcoming-row";
import { UpcomingItemActions } from "../slots";

const NO_ROWS: readonly MailUpcomingRow[] = [];

/**
 * Upcoming as a source of the Mail surface: `mail.upcoming` read whole (a
 * few a day), filtered, grouped and sorted in memory — local data, so by
 * the date IN the mail, soonest first. A row opens its thread in the reader.
 */
export function UpcomingSource({
  hostProps,
  render,
}: DataViewSourceProps<MailHostProps>): ReactNode {
  const read = useLive(mailUpcoming);
  const now = useMemo(() => new Date(), []);
  const { openThreadId, threadLink } = hostProps;
  const rows = foldResource(read, {
    loading: () => NO_ROWS,
    error: () => NO_ROWS,
    ready: (data) => data,
  });
  const viewOptions = useMemo(
    () => ({
      list: {
        renderRow: (r: MailUpcomingRow) => <UpcomingRow row={r} now={now} />,
        renderLeading: (r: MailUpcomingRow) => (
          <UpcomingDateTile row={r} now={now} />
        ),
        // The title is an island (its own tooltip when cut short) whose
        // presses stay the row's.
        bodyControls: true,
        lines: 2 as const,
        frame: "section" as const,
      },
    }),
    [now],
  );
  return render<MailUpcomingRow>({
    rows,
    readiness: read,
    collection: mailUpcoming,
    rowKey: (r) => r.id,
    overrides: OVERRIDES,
    viewOptions,
    // The row is its message; the reader opens its thread.
    selectedRowId: rows.find(
      (r) => openThreadId !== undefined && r.threadId === openThreadId,
    )?.id,
    rowActivation: (r) => threadLink(r.threadId),
    itemActions: UpcomingItemActions,
    emptyState: <NothingUpcoming />,
    footnote: <SortedMailCoverage found="its dates" />,
  });
}

const OVERRIDES = fieldOverrides(mailUpcoming, {
  title: { width: "20rem" },
  place: { visible: false },
  receivedAt: { visible: false },
  done: { visible: false },
});

/** Nothing dated from today on: the mail sorted so far holds no plans. */
function NothingUpcoming(): ReactNode {
  return (
    <Center axis="horizontal" className="py-2xl">
      <Stack gap="2xs" align="center">
        <Text variant="heading">Nothing coming up</Text>
        <Text variant="body" tone="faint">
          Bookings, invitations, bills and deliveries from your mail show up
          here.
        </Text>
      </Stack>
    </Center>
  );
}
