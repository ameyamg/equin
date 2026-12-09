import type { ReactNode } from "react";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  clearMailParcel,
  undoClearMailParcel,
  type MailParcelRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

const hideIcon = symbol("visibility-off");

/**
 * Hide: the parcel leaves Deliveries for good (its later mails do not bring
 * it back), with Undo in its toast. Any parcel, delivered or not: one stuck
 * with no news (lost, cancelled, delivered unannounced) would otherwise wait
 * out its 90 days. The mails stay where they are.
 */
export function HideParcelAction({
  row,
}: ItemActionProps<MailParcelRow>): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const failed = (err: unknown) =>
    toast({
      type: "mail-parcel-clear-failed",
      title: "Mail could not hide that parcel",
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const hide = () =>
    fetchEndpoint(clearMailParcel, {}, { body: { parcelId: row.id } }).then(
      ({ undo }) => {
        toast({
          type: "mail-parcel-clear",
          title: `Hid ${row.item}`,
          description: "",
          category: "confirmations",
          replaces: "mail-parcel-clear",
          liveAction: {
            label: "Undo",
            onClick: () => {
              fetchEndpoint(undoClearMailParcel, {}, { body: undo }).catch(
                failed,
              );
            },
          },
        });
      },
      failed,
    );
  return (
    // A click on an action is not a click on the row (which opens it).
    <span onClick={(e) => e.stopPropagation()}>
      <IconButton
        icon={hideIcon}
        label="Hide"
        tooltip="Hide from Deliveries (the mails stay where they are)"
        onClick={hide}
      />
    </span>
  );
}
