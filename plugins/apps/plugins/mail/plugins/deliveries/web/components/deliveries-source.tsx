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
  mailParcels,
  type MailParcelRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { SortedMailCoverage } from "@plugins/apps/plugins/mail/plugins/sorting/web";
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { useDeliveriesNow } from "../internal/use-today";
import { ParcelLeadTile, ParcelRow, parcelTone } from "./parcel-row";
import { ParcelMails } from "./parcel-mails";
import { DeliveriesItemActions } from "../slots";

const NO_ROWS: readonly MailParcelRow[] = [];
const truckIcon = symbol("local-shipping");

/** Deliveries' two sections, in order: what the user has not marked Done, then Done. */
const PROGRESS_LABEL = { progress: "In progress", done: "Done" } as const;

/**
 * The field Deliveries groups by: `progress`, whether the user marked the
 * parcel Done (never derived from its mails).
 */
const PROGRESS_FIELDS: FieldDef<MailParcelRow>[] = [
  {
    id: "progress",
    label: "Progress",
    type: "enum",
    value: (p) => (p.done ? "done" : "progress"),
    options: Object.entries(PROGRESS_LABEL).map(([value, label]) => ({
      value,
      label,
    })),
    sortable: true,
    filterable: true,
  },
];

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
 * few a week), one row per parcel, in two sections (In progress, Done), the
 * newest news first. A row opens in place: it grows to show its pickup and
 * tracking, and its mails are listed under it. Done / Not done is a row
 * action (hover).
 */
export function DeliveriesSource({
  hostProps,
  render,
}: DataViewSourceProps<MailHostProps>): ReactNode {
  const read = useLive(mailParcels);
  const now = useDeliveriesNow();
  const { threadLink, mailboxes, openThreadId } = hostProps;
  const rows = foldResource(read, {
    loading: () => NO_ROWS,
    error: () => NO_ROWS,
    ready: (data) => data,
  });
  const viewOptions = useMemo(
    () => ({
      list: {
        renderRow: (p: MailParcelRow, { open }: { open: boolean }) => (
          <ParcelRow parcel={p} now={now} open={open} />
        ),
        // An open row's copyable values and links are islands of their own.
        bodyControls: true,
        // An open row grows below its first lines: its tile stays by its item.
        leadAlign: "start" as const,
        renderLeading: (p: MailParcelRow) => (
          <ParcelLeadTile parcel={p} now={now} />
        ),
        detail: (p: MailParcelRow) => (
          <ParcelMails
            parcel={p}
            tone={parcelTone(p, now)}
            host={{ mailboxes, openThreadId, threadLink }}
          />
        ),
        detailOnActivate: true,
        detailExclusive: true,
        openTint: true,
        lines: 2 as const,
        frame: "section" as const,
      },
    }),
    [now, threadLink, mailboxes, openThreadId],
  );
  return render<MailParcelRow>({
    rows,
    readiness: read,
    collection: mailParcels,
    rowKey: (p) => p.id,
    overrides: OVERRIDES,
    extraFields: PROGRESS_FIELDS,
    viewOptions,
    itemActions: DeliveriesItemActions,
    emptyState: <NoParcelsSortedYet />,
    footnote: <SortedMailCoverage found="its parcels" />,
  });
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
