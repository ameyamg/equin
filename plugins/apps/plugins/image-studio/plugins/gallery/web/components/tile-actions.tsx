import type { ReactNode } from "react";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  canvasPane,
  useRemix,
  type GeneratedImageRow,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

const iterateIcon = symbol("forum");
const remixIcon = symbol("shuffle");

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
