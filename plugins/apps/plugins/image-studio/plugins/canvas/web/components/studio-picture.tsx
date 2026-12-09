import type { ReactNode } from "react";
import { getAttachmentFile } from "@plugins/infra/plugins/attachments/core";
import { assetPath } from "@plugins/infra/plugins/endpoints/core";
import { useAssetSrc } from "@plugins/infra/plugins/endpoints/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useImageViewerTrigger } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { describeRequestError } from "@plugins/media/plugins/image-gen/plugins/images/core";
import type { GeneratedImageRow } from "../internal/types";
import { useRegisterImage } from "../internal/studio-gallery";
import "./studio-picture.css";

const brokenIcon = symbol("broken-image");

export interface StudioPictureProps {
  row: GeneratedImageRow;
  /** `false`: the picture does not open the viewer (a history thumbnail). */
  opens?: boolean;
  /** Words only where the picture is big enough for them (not a contact sheet). */
  compact?: boolean;
}

/**
 * One generated image filling its box (`object-cover`): blurred and sheened
 * while it is being made, its bytes once ready — a click opens the Studio
 * viewer on it — and why, in words, when it failed. Must sit inside
 * `<StudioGallery>`.
 */
export function StudioPicture({
  row,
  opens = true,
  compact = false,
}: StudioPictureProps): ReactNode {
  if (row.state === "pending") {
    return (
      <div
        className="studio-pending size-full"
        role="img"
        aria-label="Generating"
      />
    );
  }
  if (row.state === "failed" || row.attachmentId === null) {
    return <FailedPicture row={row} compact={compact} />;
  }
  return opens ? (
    <ViewablePicture row={row} attachmentId={row.attachmentId} />
  ) : (
    <PlainPicture row={row} attachmentId={row.attachmentId} />
  );
}

function FailedPicture({
  row,
  compact,
}: {
  row: GeneratedImageRow;
  compact: boolean;
}): ReactNode {
  const why =
    row.error === null
      ? "This image was not made."
      : describeRequestError(row.error, row.provider);
  return (
    <Center className="size-full bg-muted text-muted-foreground" title={why}>
      <Stack gap="xs" align="center">
        <Icon icon={brokenIcon} />
        {compact ? null : (
          <Text
            variant="caption"
            tone="muted"
            className="line-clamp-3 text-center"
          >
            {why}
          </Text>
        )}
      </Stack>
    </Center>
  );
}

/** The bytes, loaded over the subtree's transport. */
function useImageSrc(attachmentId: string) {
  return useAssetSrc(assetPath(getAttachmentFile, { id: attachmentId }));
}

/** The picture's box while its bytes load, or why they did not. */
function Unloaded({ message }: { message: string | null }): ReactNode {
  if (message === null) return <div className="size-full bg-muted" />;
  return (
    <Center
      className="size-full bg-muted text-muted-foreground"
      title={message}
    >
      <Icon icon={brokenIcon} />
    </Center>
  );
}

function PlainPicture({
  row,
  attachmentId,
}: {
  row: GeneratedImageRow;
  attachmentId: string;
}): ReactNode {
  const src = useImageSrc(attachmentId);
  if (src.kind !== "ready")
    return <Unloaded message={src.kind === "loading" ? null : src.message} />;
  return (
    <img
      src={src.src}
      alt={row.prompt}
      className="block size-full object-cover"
      draggable={false}
    />
  );
}

function ViewablePicture({
  row,
  attachmentId,
}: {
  row: GeneratedImageRow;
  attachmentId: string;
}): ReactNode {
  const src = useImageSrc(attachmentId);
  if (src.kind !== "ready")
    return <Unloaded message={src.kind === "loading" ? null : src.message} />;
  return <LoadedPicture row={row} src={src.src} />;
}

function LoadedPicture({
  row,
  src,
}: {
  row: GeneratedImageRow;
  src: string;
}): ReactNode {
  useRegisterImage(row);
  const trigger = useImageViewerTrigger<HTMLImageElement>({
    src,
    key: row.id,
    name: row.prompt,
    sourceLabel: "Image Studio",
    width: row.width,
    height: row.height,
  });
  return (
    <img
      src={src}
      alt={row.prompt}
      className={cn(
        "studio-reveal block size-full cursor-zoom-in object-cover",
      )}
      draggable={false}
      {...trigger}
    />
  );
}
