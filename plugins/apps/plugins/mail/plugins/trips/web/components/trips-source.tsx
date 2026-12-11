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
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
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
 * in place onto its itinerary by day and its mail (`TripBody`); a move into
 * the view naming a trip ("Whole trip", "Open in Trips") opens that one.
 */
export function TripsSource({
  hostProps,
  render,
}: DataViewSourceProps<MailHostProps>): ReactNode {
  const read = useLive(mailTrips);
  const now = useTripsNow();
  const { threadLink, mailboxes, openThreadId, openRowId } = hostProps;
  const rows = foldResource(read, {
    loading: () => NO_ROWS,
    error: () => NO_ROWS,
    ready: (data) => data,
  });
  const extraFields = useMemo(() => clockFields(now), [now]);
  const viewOptions = useMemo(
    () => ({
      list: {
        renderRow: (t: MailTripRow) => <TripRow trip={t} now={now} />,
        renderLeading: (t: MailTripRow) => <TripTile trip={t} size="md" />,
        detail: (t: MailTripRow) => (
          <TripBody
            trip={t}
            host={{ mailboxes, openThreadId, threadLink }}
            now={now}
          />
        ),
        detailOnActivate: true,
        detailExclusive: true,
        ...(openRowId === undefined ? {} : { openRowId }),
        openTint: true,
        lines: 2 as const,
        frame: "section" as const,
      },
    }),
    [now, threadLink, mailboxes, openThreadId, openRowId],
  );
  return render<MailTripRow>({
    rows,
    readiness: read,
    collection: mailTrips,
    rowKey: (t) => t.id,
    overrides: OVERRIDES,
    extraFields,
    viewOptions,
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
