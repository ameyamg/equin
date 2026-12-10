import type { ReactNode } from "react";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  canvasPane,
  usePurgeImage,
  useRemix,
  useRestoreImage,
  useGenerationBlocked,
  useTrashImage,
  type GeneratedImageRow,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import { MAX_IMAGE_REFERENCES } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { usePromptReferences } from "../internal/prompt-draft";

// One action set for every tile, live or trashed (the gallery is one
// collection; the Trash is a view of it): each action answers by its row —
// the making ones and Move to trash on a live image, Restore and Delete
// permanently on a trashed one — and renders null on the other kind.

const iterateIcon = symbol("forum");
const remixIcon = symbol("shuffle");
const referenceIcon = symbol("add-photo-alternate");
const trashIcon = symbol("delete");
const restoreIcon = symbol("restore-from-trash");
const deleteForeverIcon = symbol("delete-forever");

/**
 * The tile's primary verb: Iterate on a live image, Restore on a trashed one
 * (a set has one primary — the zone's rule — so one component answers both).
 */
export function PrimaryTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  return row.trashed ? (
    <RestoreButton row={row} />
  ) : (
    <IterateButton row={row} />
  );
}

/** Iterate: the image's canvas, focused on it, with its thread beside it. */
function IterateButton({ row }: { row: GeneratedImageRow }): ReactNode {
  const openPane = useOpenPane();
  return (
    <IconButton
      icon={iterateIcon}
      label="Iterate"
      variant="default"
      {...openPane.link(
        canvasPane,
        { requestId: row.requestId, image: row.id },
        { mode: "root" },
      )}
    />
  );
}

/** Restore — no confirmation: it is the undo (canvas's `useRestoreImage`, the viewer's too). */
function RestoreButton({ row }: { row: GeneratedImageRow }): ReactNode {
  const restore = useRestoreImage();
  return (
    <IconButton
      icon={restoreIcon}
      label="Restore"
      variant="default"
      onClick={() => restore(row)}
    />
  );
}

/** Remix: the same prompt, model and settings, as a new request. Live images only. */
export function RemixTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const remix = useRemix();
  if (row.trashed) return null;
  return remix.kind === "blocked" ? (
    <IconButton
      icon={remixIcon}
      label="Remix"
      tooltip={`Remix: ${remix.message}`}
      disabled
    />
  ) : (
    <IconButton
      icon={remixIcon}
      label="Remix"
      onClick={() => remix.remix(row)}
    />
  );
}

/** Use as reference: the next request from the prompt bar starts from it. Live images only. */
export function UseAsReferenceTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const { references, addReference } = usePromptReferences();
  // A reference is for the prompt bar's next request: none while the Studio
  // cannot generate (the dock says why).
  const blocked = useGenerationBlocked();
  if (row.trashed) return null;
  const added = references.some((r) => r.id === row.id);
  const full = references.length >= MAX_IMAGE_REFERENCES;
  // Only a made image can be a reference (the server refuses the others).
  const ready = row.state === "ready";
  return (
    <IconButton
      icon={referenceIcon}
      label={
        blocked !== null
          ? `Use as reference: ${blocked}`
          : !ready
            ? "Not made yet"
            : added
              ? "Already a reference"
              : full
                ? `At most ${MAX_IMAGE_REFERENCES} reference images`
                : "Use as reference"
      }
      disabled={blocked !== null || !ready || added || full}
      onClick={() => addReference({ kind: "image", id: row.id })}
    />
  );
}

/** Move to trash: undoable from its toast; a pending image has to finish first. Live images only. */
export function TrashTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const trash = useTrashImage();
  if (row.trashed) return null;
  const pending = row.state === "pending";
  return (
    <IconButton
      icon={trashIcon}
      label={pending ? "Still being made" : "Move to trash"}
      disabled={pending}
      onClick={() => trash(row)}
    />
  );
}

/** Delete permanently — irreversible, so confirmed first (canvas's `usePurgeImage`, the viewer's too). Trashed images only. */
export function PurgeTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const purge = usePurgeImage();
  if (!row.trashed) return null;
  return (
    <IconButton
      icon={deleteForeverIcon}
      label="Delete permanently"
      onClick={() => purge(row)}
    />
  );
}
