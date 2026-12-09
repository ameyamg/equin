import type { ReactNode } from "react";
import { getAttachmentFile } from "@plugins/infra/plugins/attachments/core";
import { assetPath } from "@plugins/infra/plugins/endpoints/core";
import { useAssetSrc } from "@plugins/infra/plugins/endpoints/web";
import { rowOrStale, useLive } from "@plugins/network/plugins/live/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  generatedImages,
  type ImageReference,
} from "@plugins/media/plugins/image-gen/plugins/images/core";

const BOX = cn("size-10 rounded-sm bg-muted object-cover", rigidClass());

/**
 * A small square of an image a request names — a generated image by its id,
 * or an uploaded attachment — for the viewer's lineage. Not a viewer entry:
 * the viewer is already open.
 */
export function SmallPicture({
  reference,
}: {
  reference: ImageReference;
}): ReactNode {
  return reference.kind === "attachment" ? (
    <AttachmentSquare attachmentId={reference.id} />
  ) : (
    <GeneratedSquare imageId={reference.id} />
  );
}

function GeneratedSquare({ imageId }: { imageId: string }): ReactNode {
  const image = rowOrStale(useLive(generatedImages, { id: imageId }));
  // A trashed image reads as missing here, as its chip does: an empty box.
  if (image === undefined || image.trashed || image.attachmentId === null)
    return <span className={BOX} />;
  return <AttachmentSquare attachmentId={image.attachmentId} />;
}

function AttachmentSquare({
  attachmentId,
}: {
  attachmentId: string;
}): ReactNode {
  const src = useAssetSrc(assetPath(getAttachmentFile, { id: attachmentId }));
  if (src.kind !== "ready")
    return (
      <span
        className={BOX}
        title={src.kind === "loading" ? undefined : src.message}
      />
    );
  return <img src={src.src} alt="" className={BOX} draggable={false} />;
}
