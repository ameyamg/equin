import type { ReactNode } from "react";
import {
  Pane,
  PaneChrome,
  defineRoute,
  resolveRow,
  useOpenPane,
  type PaneExpandTarget,
  type ResolveResult,
} from "@plugins/primitives/plugins/pane/web";
import {
  RowView,
  rowOrStale,
  useLive,
} from "@plugins/network/plugins/live/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  generatedImages,
  imgIdKind,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { CopyButton } from "@plugins/primitives/plugins/copy-to-clipboard/web";
import { synthesiseTitleFallback } from "@plugins/tasks/plugins/task-title/core";
import { imageStudioApp } from "@plugins/apps/plugins/image-studio/plugins/shell/core";
import { StudioGallery } from "./internal/studio-gallery";
import { StudioPicture } from "./components/studio-picture";
import { ImageDetails } from "./components/image-details";
import { canvasPane } from "./panes";
import "./components/peek-pane.css";

/**
 * One generated image as a column beside whatever named it (an `img-…` chip
 * in a transcript): the picture — a click opens the Studio viewer — and its
 * details. Expand is the image's canvas in Image Studio.
 */
export const imagePeekPane = Pane.define({
  route: defineRoute({
    id: "image-studio-image-peek",
    segment: "image/:imageId",
  }),
  app: imageStudioApp,
  title: { useText: useImagePeekTitle, fallback: "Image" },
  useResolve: useImagePeekResolve,
  expand: { app: imageStudioApp, useTarget: useImagePeekExpand },
  component: ImagePeek,
});

/**
 * The image by id — a trashed one too: viewable here, its details marked In
 * the trash (`ImageDetails`), as everywhere an image is opened by id.
 */
function useImageRow(imageId: string) {
  return useLive(generatedImages, { id: imgIdKind.key(imageId) });
}

function useImagePeekTitle({
  imageId,
}: {
  imageId: string;
}): string | undefined {
  const row = rowOrStale(useImageRow(imageId));
  return row === undefined ? undefined : synthesiseTitleFallback(row.prompt);
}

function useImagePeekResolve({ imageId }: { imageId: string }): ResolveResult {
  return resolveRow(useImageRow(imageId));
}

/** Expand: the image's canvas, focused on it, a fresh route in the Studio. */
function useImagePeekExpand({
  imageId,
}: {
  imageId: string;
}): PaneExpandTarget {
  const openPane = useOpenPane();
  const row = rowOrStale(useImageRow(imageId));
  if (row === undefined) return { kind: "pending" };
  return {
    kind: "ready",
    target: openPane.to(
      canvasPane,
      { requestId: row.requestId, image: row.id },
      { mode: "root" },
    ),
  };
}

/** The header's copy action: the image's `img-…` id, what an agent or a
 *  message names it by. The id is the pane's own param, so it is there at once. */
export function CopyImageIdAction(): ReactNode {
  const { imageId } = imagePeekPane.useParams();
  return <CopyButton text={imageId} tooltip={`Copy id ${imageId}`} />;
}

function ImagePeek(): ReactNode {
  const { imageId } = imagePeekPane.useParams();
  return (
    <PaneChrome pane={imagePeekPane} layout="flow">
      <RowView
        row={useImageRow(imageId)}
        subject="the image"
        missing={
          <Text variant="body" tone="muted">
            This image was deleted.
          </Text>
        }
      >
        {(row) => (
          <StudioGallery>
            <Stack gap="md">
              <div
                className="studio-peek-picture"
                style={{ aspectRatio: `${row.width} / ${row.height}` }}
              >
                <StudioPicture row={row} />
              </div>
              <ImageDetails imageId={row.id} />
            </Stack>
          </StudioGallery>
        )}
      </RowView>
    </PaneChrome>
  );
}
