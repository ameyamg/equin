import { useCallback } from "react";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useUndoableTrash } from "@plugins/infra/plugins/trash/web";
import { useUndoRedo } from "@plugins/primitives/plugins/undo-redo/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { trashGeneratedImageEndpoint } from "@plugins/media/plugins/image-gen/plugins/images/core";
import type { GeneratedImageRow } from "./types";

/**
 * Move an image to the trash — instant and reversible, so no confirmation:
 * the toast's Undo (and Cmd+Z, the same tab-wide undo entry) restores it. The
 * image leaves every Studio surface through the live collection, and waits in
 * the gallery's Trash tab for 30 days. The one trash path of the gallery's
 * tile and the viewer, so they cannot drift.
 */
export function useTrashImage(): (row: GeneratedImageRow) => Promise<void> {
  const fetchEndpoint = useFetchEndpoint();
  const trashWithUndo = useUndoableTrash();
  const { undo } = useUndoRedo();
  const toast = useToast();
  return useCallback(
    async (row: GeneratedImageRow) => {
      const outcome = await trashWithUndo({
        label: "Move image to trash",
        trash: () => fetchEndpoint(trashGeneratedImageEndpoint, { id: row.id }),
      });
      // Already trashed (another tab got there first): nothing to undo.
      if (!outcome.trashed) return;
      toast({
        type: "image-studio.image-trashed",
        category: "confirmations",
        title: "Image moved to trash",
        description: row.prompt,
        liveAction: { label: "Undo", onClick: () => undo() },
      });
    },
    [fetchEndpoint, trashWithUndo, undo, toast],
  );
}
