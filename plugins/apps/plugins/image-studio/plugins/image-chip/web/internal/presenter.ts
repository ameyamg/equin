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

/** An image's chip title — its prompt — from the gallery's by-id row read. */
export function useImageReferent(id: string): IdReferentState {
  return rowReferent(
    useLive(generatedImages, { id: imgIdKind.key(id) }),
    (image) => image.prompt,
  );
}

/** The image's peek beside the text; its Expand is the image's canvas. */
export function useImagePane(id: string): PaneTarget {
  return paneTarget(imagePeekPane, { imageId: imgIdKind.key(id) });
}
