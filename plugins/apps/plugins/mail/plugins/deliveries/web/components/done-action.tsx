import type { ReactNode } from "react";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  setMailParcelDone,
  type MailParcelRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

const doneIcon = symbol("check");
const undoneIcon = symbol("undo");

/**
 * Done: the parcel moves to Deliveries' Done section (its later mails keep it
 * there), with Undo in its toast; on a Done parcel, Not done moves it back.
 * Any parcel, delivered or not: whether it is done is the user's word alone.
 * The mails stay where they are.
 */
export function ParcelDoneAction({
  row,
}: ItemActionProps<MailParcelRow>): ReactNode {
  return <ParcelDoneToggle parcel={row} />;
}

/** Done / Not done on one parcel (Deliveries' row action, the Inbox parcel
 *  bundle's own action). */
export function ParcelDoneToggle({
  parcel: row,
}: {
  parcel: MailParcelRow;
}): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const failed = (err: unknown) =>
    toast({
      type: "mail-parcel-done-failed",
      title: "Mail could not change that parcel",
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const set = (done: boolean) =>
    fetchEndpoint(setMailParcelDone, {}, { body: { parcelId: row.id, done } });
  const toggle = () =>
    set(!row.done).then(() => {
      toast({
        type: "mail-parcel-done",
        title: row.done
          ? `${row.item} is in progress again`
          : `Done: ${row.item}`,
        description: "",
        category: "confirmations",
        replaces: "mail-parcel-done",
        liveAction: {
          label: "Undo",
          onClick: () => {
            set(row.done).catch(failed);
          },
        },
      });
    }, failed);
  return (
    // A click on an action is not a click on the row (which opens it).
    <span onClick={(e) => e.stopPropagation()}>
      {row.done ? (
        <IconButton
          icon={undoneIcon}
          label="Not done"
          tooltip="Move back to In progress"
          onClick={toggle}
        />
      ) : (
        <IconButton
          icon={doneIcon}
          label="Done"
          tooltip="Mark as done (the mails stay where they are)"
          onClick={toggle}
        />
      )}
    </span>
  );
}
