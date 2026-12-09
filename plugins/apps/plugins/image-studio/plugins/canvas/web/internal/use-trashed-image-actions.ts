import { useCallback } from "react";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useConfirmDialog } from "@plugins/primitives/plugins/overlay/plugins/imperative-dialog/plugins/confirm/web";
import { purgeTrash, restoreTrash } from "@plugins/infra/plugins/trash/core";
import { IMAGE_TRASH_SOURCE } from "@plugins/media/plugins/image-gen/plugins/images/core";
import type { GeneratedImageRow } from "./types";

/**
 * Restore a trashed image — no confirmation: it is the undo. It leaves the
 * Trash and is back on every Studio surface, live. The one restore path of
 * the gallery's Trash tile and the viewer, so they cannot drift.
 */
export function useRestoreImage(): (row: GeneratedImageRow) => Promise<void> {
  const fetchEndpoint = useFetchEndpoint();
  return useCallback(
    async (row: GeneratedImageRow) => {
      await fetchEndpoint(restoreTrash, {
        sourceId: IMAGE_TRASH_SOURCE,
        entryId: trashEntryOf(row),
      });
    },
    [fetchEndpoint],
  );
}

/**
 * Delete a trashed image permanently — irreversible, so asked first (a
 * confirm dialog); resolves once the dialog is answered. The one purge path
 * of the gallery's Trash tile and the viewer.
 */
export function usePurgeImage(): (row: GeneratedImageRow) => Promise<void> {
  const fetchEndpoint = useFetchEndpoint();
  const confirm = useConfirmDialog();
  return useCallback(
    async (row: GeneratedImageRow) => {
      await confirm({
        title: "Delete permanently?",
        description: "The image is removed for good. This cannot be undone.",
        confirmLabel: "Delete permanently",
        onConfirm: () =>
          fetchEndpoint(purgeTrash, {
            sourceId: IMAGE_TRASH_SOURCE,
            entryId: trashEntryOf(row),
          }),
      });
    },
    [fetchEndpoint, confirm],
  );
}

/** A trashed image's ledger entry: always set on a trashed row (the table's check). */
function trashEntryOf(row: GeneratedImageRow): string {
  if (!row.trashed || row.trashEntryId === null)
    throw new Error(`image ${row.id} is not in the trash: no trash entry`);
  return row.trashEntryId;
}
