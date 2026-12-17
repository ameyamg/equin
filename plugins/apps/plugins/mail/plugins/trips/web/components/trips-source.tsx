import { useMemo, type ReactNode } from "react";
import {
  fieldOverrides,
  type DataViewSourceProps,
  type FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  mailTrips,
  type MailTripRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { SortedMailCoverage } from "@plugins/apps/plugins/mail/plugins/sorting/web";
import { listMembers } from "@plugins/primitives/plugins/data-view/plugins/list/web";
import {
  bundleThreadsRead,
  mailThreadsStepper,
  threadSelection,
  useThreadMembers,
  type MailHostProps,
} from "@plugins/apps/plugins/mail/plugins/threads/web";
import { tripSection, type TripSection } from "../internal/trip-line";
import { useTripsNow } from "../internal/use-now";
import { TripBody } from "./trip-body";
import { TripRow } from "./trip-row";
import { TripTile } from "./trip-tile";

const NO_ROWS: readonly MailTripRow[] = [];
const planeIcon = symbol("flight");

/** The sections, in the order Trips shows them (the prototype's `TSEC`). */
const SECTION_LABEL: Record<TripSection, string> = {
  now: "Now",
  up: "Upcoming",
};

/**
 * The field Trips groups by, read against the browser's clock (a trip is
 * under way from its start): `state`, Now or Upcoming. Ended trips are left
 * out by the view's own rule (`endsAt` on or after Today).
 */
function clockFields(now: Date): FieldDef<MailTripRow>[] {
  return [
    {
      id: "state",
      label: "State",
      type: "enum",
      value: (t) => tripSection(t, now),
      options: Object.entries(SECTION_LABEL).map(([value, label]) => ({
        value,
        label,
      })),
      sortable: true,
      filterable: true,
    },
  ];
}

const OVERRIDES = fieldOverrides(mailTrips, {
  startsAt: { visible: false },
  endsAt: { visible: false },
  lastAt: { visible: false },
});

/**
 * Trips as a source of the Mail surface: `mail.trips` read whole (a few a
 * year), one card per trip — its tile, name, dates and nights, how far off
 * and its latest change — in Now and Upcoming, soonest first. A trip opens
 * in place onto its itinerary by day (`TripBody`) and its threads — the
 * thread list's own rows (data-view list's `members`, `useThreadMembers`):
 * selectable, stepped through with j / k, opening in the reader. A move into
 * the view naming a trip ("Whole trip", "Open in Trips") opens that one, as
 * does the thread open in the reader.
 */
export function TripsSource({
  hostProps,
  render,
}: DataViewSourceProps<MailHostProps>): ReactNode {
  const read = useLive(mailTrips);
  const now = useTripsNow();
  const { threadLink, mailboxes, openThreadId, openRowId } = hostProps;
  const threadParts = useThreadMembers(hostProps);
  const rows = foldResource(read, {
    loading: () => NO_ROWS,
    error: () => NO_ROWS,
    ready: (data) => data,
  });
  const extraFields = useMemo(() => clockFields(now), [now]);
  // The trip holding the thread open in the reader (its mails name it).
  const selectedOwner = useMemo(
    () =>
      openThreadId === undefined
        ? undefined
        : rows.find((t) =>
            t.detail.mails.some((m) => m.threadId === openThreadId),
          )?.id,
    [rows, openThreadId],
  );
  const viewOptions = useMemo(
    () => ({
      list: {
        renderRow: (t: MailTripRow) => <TripRow trip={t} now={now} />,
        renderLeading: (t: MailTripRow) => <TripTile trip={t} size="md" />,
        members: listMembers({
          ...threadParts,
          read: (t: MailTripRow) => bundleThreadsRead("trip", t.id),
          body: (t: MailTripRow) => (
            <TripBody
              trip={t}
              host={{ mailboxes, openThreadId, threadLink }}
              now={now}
            />
          ),
          ...(selectedOwner === undefined ? {} : { selectedOwner }),
        }),
        detailOnActivate: true,
        ...(openRowId === undefined ? {} : { openRowId }),
        openTint: true,
        frame: "section" as const,
        // j / k step through the open trip's threads, as the thread list's.
        stepKeys: mailThreadsStepper,
      },
    }),
    [
      now,
      threadLink,
      mailboxes,
      openThreadId,
      openRowId,
      threadParts,
      selectedOwner,
    ],
  );
  // The threads under a trip are selectable: the thread list's bar.
  const selection = useMemo(() => threadSelection(false), []);
  return render<MailTripRow>({
    rows,
    readiness: read,
    collection: mailTrips,
    rowKey: (t) => t.id,
    overrides: OVERRIDES,
    extraFields,
    viewOptions,
    selection,
    selectedRowId: openThreadId,
    emptyState: <NoTripsYet />,
    footnote: <SortedMailCoverage found="its trips" />,
  });
}

/**
 * No trip in the mail sorted so far — trips are read from mail sorted since
 * Trips came, never from mail sorted before.
 */
function NoTripsYet(): ReactNode {
  return (
    <Center axis="horizontal" className="py-2xl">
      <Stack gap="xs" align="center">
        <Icon icon={planeIcon} className="size-7 text-faint-foreground" />
        <Text variant="heading">No trip planned</Text>
        <Text variant="body" tone="faint">
          Trips show up here from your travel bookings once Mail has sorted
          their mails.
        </Text>
      </Stack>
    </Center>
  );
}
