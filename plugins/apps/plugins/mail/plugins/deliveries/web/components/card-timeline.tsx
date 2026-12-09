import type { ReactNode } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { mailParcels } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { MAIL_DELIVERIES_VIEW } from "@plugins/apps/plugins/mail/plugins/threads/core";
import type { FactCardExtraProps } from "@plugins/apps/plugins/mail/plugins/facts/web";
import { timelineOf } from "../internal/parcel-line";
import { useDeliveriesNow } from "../internal/use-today";
import { ParcelTimeline } from "./parcel-timeline";
import { parcelTone } from "./parcel-row";
import { SuspiciousCardNote, useSuspiciousDeliveries } from "./suspicious";

/**
 * Under a delivery mail's card in the reader (the prototype's `.ptl`): the
 * whole timeline of the parcel the mail belongs to — this mail reads "This
 * mail", the others open in the reader — and All deliveries →. Nothing for
 * a parcel of one mail, or before the parcels are read. A suspicious mail
 * (its sender not confirmed) first says so, with Sender is genuine.
 */
export function CardTimeline({
  messageId,
  threadLink,
  openView,
}: FactCardExtraProps): ReactNode {
  const read = useLive(mailParcels);
  const now = useDeliveriesNow();
  const fmt = useDateFormatter();
  const suspicious = useSuspiciousDeliveries().find(
    (m) => m.messageId === messageId,
  );
  // Before the parcels are read (or if they cannot be), the card stands alone.
  const parcel = foldResource(read, {
    loading: () => undefined,
    error: () => undefined,
    ready: (rows) =>
      rows.find((p) => p.detail.events.some((e) => e.messageId === messageId)),
  });
  const note =
    suspicious === undefined ? null : <SuspiciousCardNote mail={suspicious} />;
  if (parcel === undefined || parcel.detail.events.length < 2)
    return note === null ? null : (
      <Stack gap="xs" className="border-t border-border pt-smd">
        {note}
      </Stack>
    );
  return (
    <Stack gap="xs" className="border-t border-border pt-smd">
      {note}
      <ParcelTimeline
        entries={timelineOf(parcel, now, fmt)}
        tone={parcelTone(parcel, now)}
        here={messageId}
        threadLink={threadLink}
        whenWidth="w-24"
      />
      <Stack gap="none" align="start">
        <Button
          variant="link"
          onClick={() => openView(MAIL_DELIVERIES_VIEW.id)}
        >
          All deliveries →
        </Button>
      </Stack>
    </Stack>
  );
}
