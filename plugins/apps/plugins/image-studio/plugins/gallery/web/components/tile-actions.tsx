import type { ReactNode } from "react";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  canvasPane,
  useRemix,
  useTrashImage,
  type GeneratedImageRow,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import { MAX_IMAGE_REFERENCES } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { usePromptReferences } from "../internal/prompt-draft";

const iterateIcon = symbol("forum");
const remixIcon = symbol("shuffle");
const referenceIcon = symbol("add-photo-alternate");
const trashIcon = symbol("delete");

/** Iterate: the image's canvas, focused on it, with its thread beside it. */
export function IterateTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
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

/** Remix: the same prompt, model and settings, as a new request. */
export function RemixTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const remix = useRemix();
  return (
    <IconButton icon={remixIcon} label="Remix" onClick={() => remix(row)} />
  );
}

/** Use as reference: the next request from the prompt bar starts from it. */
export function UseAsReferenceTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const { references, addReference } = usePromptReferences();
  const added = references.some((r) => r.id === row.id);
  const full = references.length >= MAX_IMAGE_REFERENCES;
  // Only a made image can be a reference (the server refuses the others).
  const ready = row.state === "ready";
  return (
    <IconButton
      icon={referenceIcon}
      label={
        !ready
          ? "Not made yet"
          : added
            ? "Already a reference"
            : full
              ? `At most ${MAX_IMAGE_REFERENCES} reference images`
              : "Use as reference"
      }
      disabled={!ready || added || full}
      onClick={() => addReference({ kind: "image", id: row.id })}
    />
  );
}

/** Move to trash: undoable from its toast; a pending image has to finish first. */
export function TrashTileAction({
  row,
}: ItemActionProps<GeneratedImageRow>): ReactNode {
  const trash = useTrashImage();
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
