import { useMemo, type ReactNode } from "react";
import {
  fieldOverrides,
  type DataViewSourceProps,
  type FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  mailParcels,
  mailUntrackedDeliveries,
  parcelDue,
  parcelState,
  type MailParcelRow,
  type ParcelSection,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { SortedMailCoverage } from "@plugins/apps/plugins/mail/plugins/sorting/web";
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { useDeliveriesNow } from "../internal/use-today";
import { ParcelLeadTile, ParcelRow } from "./parcel-row";
import { ParcelDetail } from "./parcel-detail";

const NO_ROWS: readonly MailParcelRow[] = [];
const warnIcon = symbol("warning");
const truckIcon = symbol("local-shipping");

/** The sections, in the order Deliveries shows them (the prototype's `PSEC`). */
const SECTION_LABEL: Record<ParcelSection, string> = {
  need: "Needs you",
  today: "Today",
  way: "On the way",
  late: "Running late",
  gone: "Delivered",
};

/**
 * The fields Deliveries groups and sorts by, read against the browser's
 * clock (a parcel's section moves with the day): `state`, its section, and
 * `due`, the day it is due by (its to-do's, its ETA, or when it came).
 */
function clockFields(now: Date): FieldDef<MailParcelRow>[] {
  return [
    {
      id: "state",
      label: "State",
      type: "enum",
      value: (p) => parcelState(p, now).section,
      options: Object.entries(SECTION_LABEL).map(([value, label]) => ({
        value,
        label,
      })),
      sortable: true,
      filterable: true,
    },
    {
      id: "due",
      label: "Due",
      type: "date",
      value: (p) => parcelDue(p, parcelState(p, now)),
      sortable: true,
      filterable: false,
    },
  ];
}

const OVERRIDES = fieldOverrides(mailParcels, {
  shop: { visible: false },
  carrier: { visible: false },
  tracking: { visible: false },
  order: { visible: false },
  eta: { visible: false },
  lastAt: { visible: false },
});

/**
 * Deliveries as a source of the Mail surface: `mail.parcels` read whole (a
 * few a week), one row per parcel, grouped by what it needs (Needs you,
 * Today, On the way, Running late, Delivered) and sorted by when it is due.
 * A row opens in place onto its detail and timeline.
 */
export function DeliveriesSource({
  hostProps,
  render,
}: DataViewSourceProps<MailHostProps>): ReactNode {
  const read = useLive(mailParcels);
  const now = useDeliveriesNow();
  const { threadLink } = hostProps;
  const rows = foldResource(read, {
    loading: () => NO_ROWS,
    error: () => NO_ROWS,
    ready: (data) => data,
  });
  const extraFields = useMemo(() => clockFields(now), [now]);
  const viewOptions = useMemo(
    () => ({
      list: {
        renderRow: (p: MailParcelRow) => <ParcelRow parcel={p} now={now} />,
        renderLeading: (p: MailParcelRow) => (
          <ParcelLeadTile parcel={p} now={now} />
        ),
        detail: (p: MailParcelRow) => (
          <ParcelDetail parcel={p} now={now} threadLink={threadLink} />
        ),
        detailOnActivate: true,
        detailExclusive: true,
        openTint: true,
        lines: 2 as const,
        frame: "section" as const,
      },
    }),
    [now, threadLink],
  );
  return render<MailParcelRow>({
    rows,
    readiness: read,
    collection: mailParcels,
    rowKey: (p) => p.id,
    overrides: OVERRIDES,
    extraFields,
    viewOptions,
    emptyState: <NoParcelsSortedYet />,
    footnote: (
      <Stack gap="none">
        <UntrackedNote threadLink={threadLink} />
        <SortedMailCoverage found="its parcels" />
      </Stack>
    ),
  });
}

/**
 * The delivery mails Deliveries does not track (the prototype's `.pfoot`):
 * a mail claiming a shop or carrier its sender is not. Never a parcel; only
 * this line, with the mail to open.
 */
function UntrackedNote({
  threadLink,
}: {
  threadLink: MailHostProps["threadLink"];
}): ReactNode {
  const read = useLive(mailUntrackedDeliveries);
  // Nothing to say until it is known there is one.
  const mails = foldResource(read, {
    loading: () => [],
    error: () => [],
    ready: (d) => d.mails,
  });
  const first = mails[0];
  if (first === undefined) return null;
  const n = mails.length;
  return (
    <Line className="gap-sm py-md">
      <Icon icon={warnIcon} className="size-3.5 text-destructive" />
      <Text variant="caption" tone="faint">
        {n === 1
          ? "Not tracked: a delivery mail from a suspicious sender."
          : `Not tracked: ${n} delivery mails from suspicious senders.`}
      </Text>
      <Button variant="link" {...activationProps(threadLink(first.threadId))}>
        Open it
      </Button>
    </Line>
  );
}

/**
 * No parcel in the mail sorted SO FAR — never "nothing on its way": older
 * mail is sorted only once a list loads it (the footnote says how far).
 */
function NoParcelsSortedYet(): ReactNode {
  return (
    <Center axis="horizontal" className="py-2xl">
      <Stack gap="xs" align="center">
        <Icon icon={truckIcon} className="size-7 text-faint-foreground" />
        <Text variant="heading">No parcels in the mail sorted so far</Text>
        <Text variant="body" tone="faint">
          Parcels from your order and shipping mails show up here once Mail has
          loaded and sorted them.
        </Text>
      </Stack>
    </Center>
  );
}
