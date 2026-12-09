import type { ReactNode } from "react";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  hideMailUpcoming,
  undoHideMailUpcoming,
  type MailUpcomingRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

const hideIcon = symbol("visibility-off");

/**
 * Hide: the row leaves Upcoming for good, with Undo in its toast. Apart from
 * Done — the mail stays where it is.
 */
export function HideUpcomingAction({
  row,
}: ItemActionProps<MailUpcomingRow>): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const failed = (err: unknown) =>
    toast({
      type: "mail-upcoming-hide-failed",
      title: "Mail could not hide that",
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const hide = () =>
    fetchEndpoint(hideMailUpcoming, {}, { body: { id: row.id } }).then(
      ({ undo }) => {
        toast({
          type: "mail-upcoming-hide",
          title: `Hid ${row.title}`,
          description: "",
          category: "confirmations",
          replaces: "mail-upcoming-hide",
          liveAction: {
            label: "Undo",
            onClick: () => {
              fetchEndpoint(undoHideMailUpcoming, {}, { body: undo }).catch(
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
        tooltip="Hide from Upcoming (the mail stays where it is)"
        onClick={hide}
      />
    </span>
  );
}
