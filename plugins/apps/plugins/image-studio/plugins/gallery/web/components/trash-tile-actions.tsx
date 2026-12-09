import type { ReactNode } from "react";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useConfirmDialog } from "@plugins/primitives/plugins/overlay/plugins/imperative-dialog/plugins/confirm/web";
import { purgeTrash, restoreTrash } from "@plugins/infra/plugins/trash/core";
import { IMAGE_TRASH_SOURCE } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type { TrashedImageRow } from "./gallery-sources";

const restoreIcon = symbol("restore-from-trash");
const deleteForeverIcon = symbol("delete-forever");

/** Restore — no confirmation: it is the undo. The tile leaves the Trash live. */
export function RestoreTileAction({
  row,
}: ItemActionProps<TrashedImageRow>): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  return (
    <IconButton
      icon={restoreIcon}
      label="Restore"
      variant="default"
      onClick={() =>
        fetchEndpoint(restoreTrash, {
          sourceId: IMAGE_TRASH_SOURCE,
          entryId: entryOf(row),
        })
      }
    />
  );
}

/** Delete permanently — irreversible, so asked first. */
export function PurgeTileAction({
  row,
}: ItemActionProps<TrashedImageRow>): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const confirm = useConfirmDialog();
  return (
    <IconButton
      icon={deleteForeverIcon}
      label="Delete permanently"
      onClick={() => {
        void confirm({
          title: "Delete permanently?",
          description: "The image is removed for good. This cannot be undone.",
          confirmLabel: "Delete permanently",
          onConfirm: () =>
            fetchEndpoint(purgeTrash, {
              sourceId: IMAGE_TRASH_SOURCE,
              entryId: entryOf(row),
            }),
        });
      }}
    />
  );
}

/** A trashed image's ledger entry: always set on a trashed row (the table's check). */
function entryOf(row: TrashedImageRow): string {
  if (row.trashEntryId === null)
    throw new Error(`trashed image ${row.id} names no trash entry`);
  return row.trashEntryId;
}
