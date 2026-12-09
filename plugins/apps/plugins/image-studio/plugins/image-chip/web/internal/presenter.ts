import { useLive } from "@plugins/network/plugins/live/web";
import {
  paneTarget,
  type PaneTarget,
} from "@plugins/primitives/plugins/pane/web";
import { rowReferent } from "@plugins/active-data/plugins/id-chip/web";
import type { IdReferentState } from "@plugins/ids/web";
import {
  generatedImages,
  imgIdKind,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { imagePeekPane } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

/**
 * An image's chip title — its prompt — from the gallery's by-id row read. A
 * by-id read resolves a trashed image too (it applies no default scope), so a
 * trashed one is answered missing here — as the server's referent
 * (`server/internal/referent.ts`) answers it to text a model reads.
 */
export function useImageReferent(id: string): IdReferentState {
  const read = useLive(generatedImages, { id: imgIdKind.key(id) });
  if (read.status === "ready" && read.found && read.row.trashed)
    return { status: "missing" };
  return rowReferent(read, (image) => image.prompt);
}

/** The image's peek beside the text; its Expand is the image's canvas. */
export function useImagePane(id: string): PaneTarget {
  return paneTarget(imagePeekPane, { imageId: imgIdKind.key(id) });
}
