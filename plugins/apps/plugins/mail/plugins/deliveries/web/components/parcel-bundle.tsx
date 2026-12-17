import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  mailParcels,
  type MailParcelRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { MailBundleProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { useDeliveriesNow } from "../internal/use-today";
import { ParcelBody, ParcelLeadTile, ParcelRow } from "./parcel-row";
import { ParcelDoneToggle } from "./done-action";

/**
 * The parcel an Inbox bundle row stands for (`p:<id>`), read from
 * `mail.parcels` (read whole, as Deliveries reads it): `loading` while not
 * known, `missing` once its id moved (a later mail merged it into another
 * parcel: the row refolds with the next read of the Inbox). A failed read
 * throws — the bundle's slot draws the failure.
 */
function useBundleParcel(
  value: string,
):
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "ready"; parcel: MailParcelRow } {
  const read = useLive(mailParcels);
  if (read.status === "loading") return { kind: "loading" };
  if (read.status === "error") throw read.error;
  const parcel = read.data.find((p) => p.id === value);
  return parcel === undefined ? { kind: "missing" } : { kind: "ready", parcel };
}

/** A parcel's Inbox row: the row Deliveries draws for it. */
export function ParcelBundleRow({ group }: MailBundleProps): ReactNode {
  const now = useDeliveriesNow();
  const read = useBundleParcel(group.valueKey);
  if (read.kind === "loading") return <Loading variant="text" />;
  if (read.kind === "missing")
    return (
      <Text variant="caption" tone="faint">
        This parcel has changed — it shows again in a moment.
      </Text>
    );
  return <ParcelRow parcel={read.parcel} now={now} />;
}

/** A parcel's Inbox glyph: its date tile (or late / delivered glyph). */
export function ParcelBundleLeading({ group }: MailBundleProps): ReactNode {
  const now = useDeliveriesNow();
  const read = useBundleParcel(group.valueKey);
  return read.kind === "ready" ? (
    <ParcelLeadTile parcel={read.parcel} now={now} />
  ) : null;
}

/** An open parcel's Inbox body, above its threads: pickup, tracking, to-do. */
export function ParcelBundleBody({ group }: MailBundleProps): ReactNode {
  const now = useDeliveriesNow();
  const read = useBundleParcel(group.valueKey);
  return read.kind === "ready" ? (
    <ParcelBody parcel={read.parcel} now={now} />
  ) : null;
}

/** A parcel's own Inbox action, before the bundle's: Done / Not done. */
export function ParcelBundleActions({ group }: MailBundleProps): ReactNode {
  const read = useBundleParcel(group.valueKey);
  return read.kind === "ready" ? (
    <ParcelDoneToggle parcel={read.parcel} />
  ) : null;
}
