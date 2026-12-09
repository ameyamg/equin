import type { ReactNode } from "react";
import {
  RowView,
  rowOrStale,
  useLive,
  type LiveRowResult,
} from "@plugins/network/plugins/live/web";
import {
  ResourceErrorInline,
  foldResource,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  ViewerDetailsRow,
  ViewerDetailsSection,
} from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { useConversation } from "@plugins/conversations/web";
import { OpenConversationButton } from "@plugins/conversations/plugins/agent-thread/web";
import {
  generatedImages,
  imageRequests,
  type ImageReference,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { useModelLabel } from "../internal/use-model-label";
import { usePairNames } from "./pair-tag";
import {
  formatDuration,
  formatUsd,
  qualityWord,
  sizeWord,
} from "../internal/format";
import type { GeneratedImageRow, ImageRequestRow } from "../internal/types";
import { SmallPicture } from "./small-picture";

/**
 * The viewer's Info panel for one generated image — a trashed one too
 * (marked "In the trash"): its prompt (and the
 * provider's revised one), the conversation it was made in, its settings
 * (size, quality, model, duration, cost, created) and its lineage — the
 * images it was made from and the others of its batch.
 */
export function ImageDetails({ imageId }: { imageId: string }): ReactNode {
  const image = useLive(generatedImages, { id: imageId });
  return (
    <RowView
      row={image}
      subject="the image"
      missing={
        <Text variant="body" tone="muted">
          This image was deleted.
        </Text>
      }
    >
      {(row) => <Details image={row} />}
    </RowView>
  );
}

function Details({ image }: { image: GeneratedImageRow }): ReactNode {
  const requestRead = useLive(imageRequests, { id: image.requestId });
  // The request adds what only it knows (how long it took, what it was made
  // from); until it answers those rows are left out.
  const request = rowOrStale(requestRead);
  const model = useModelLabel(image.model);
  const names = usePairNames(image.model, image.settings.quality);
  const format = useDateFormatter();
  const settings = image.settings;
  return (
    <>
      {/* A trashed image opened by id (a Trash tile, its peek) is viewable,
          and says where it is — the one rule of every by-id Studio surface. */}
      {image.trashed && image.deletedAt !== null ? (
        <ViewerDetailsSection title="In the trash">
          <Text variant="body" tone="muted">
            Moved to the trash {format.dateTime(new Date(image.deletedAt))}. It
            is deleted for good 30 days later unless restored.
          </Text>
        </ViewerDetailsSection>
      ) : null}
      <ViewerDetailsSection title="Prompt">
        <Text variant="body">{image.prompt}</Text>
        {image.revisedPrompt !== null &&
        image.revisedPrompt !== image.prompt ? (
          <Text variant="caption" tone="muted">
            Revised: {image.revisedPrompt}
          </Text>
        ) : null}
      </ViewerDetailsSection>
      {image.conversationId === null ? null : (
        <ViewerDetailsSection title="Conversation">
          <ConversationRow
            conversationId={image.conversationId}
            origin={image.origin}
          />
        </ViewerDetailsSection>
      )}
      <ViewerDetailsSection title="Settings">
        <ViewerDetailsRow label="Size">
          {sizeWord(settings.size)} · {image.width} × {image.height}
        </ViewerDetailsRow>
        {settings.quality === null ? null : (
          <ViewerDetailsRow label="Quality">
            {qualityWord(settings.quality)}
          </ViewerDetailsRow>
        )}
        <ViewerDetailsRow label="Model">
          {names.maker === null ? model : `${model} · by ${names.maker}`}
        </ViewerDetailsRow>
        {names.account === null ? null : (
          <ViewerDetailsRow label="Billed to">{names.account}</ViewerDetailsRow>
        )}
        {request?.durationMs == null ? null : (
          <ViewerDetailsRow label="Took">
            {formatDuration(request.durationMs)}
          </ViewerDetailsRow>
        )}
        {image.costUsd === null ? null : (
          <ViewerDetailsRow label="Cost">
            {formatUsd(image.costUsd)}
          </ViewerDetailsRow>
        )}
        <ViewerDetailsRow label="Created">
          {format.dateTime(new Date(image.createdAt))}
        </ViewerDetailsRow>
      </ViewerDetailsSection>
      <RequestUnread read={requestRead} />
      <Lineage image={image} request={request} />
    </>
  );
}

/**
 * Why the request's own rows are missing, when its read failed or it is gone
 * (an image's request is never deleted before it: said, not hidden).
 */
function RequestUnread({
  read,
}: {
  read: LiveRowResult<ImageRequestRow>;
}): ReactNode {
  if (read.status === "error" && read.stale === undefined)
    return (
      <ViewerDetailsSection title="Request">
        <ResourceErrorInline
          variant="inline"
          subject="the request"
          error={read.error}
          refetch={read.refetch}
        />
      </ViewerDetailsSection>
    );
  if (read.status === "ready" && !read.found)
    return (
      <ViewerDetailsSection title="Request">
        <Text variant="caption" tone="muted">
          The request this image was made by is gone.
        </Text>
      </ViewerDetailsSection>
    );
  return null;
}

/** The conversation the image was made in: its title, and a way to open it. */
function ConversationRow({
  conversationId,
  origin,
}: {
  conversationId: string;
  origin: GeneratedImageRow["origin"];
}): ReactNode {
  const conversation = useConversation(conversationId);
  const title = foldResource(conversation, {
    loading: () => null,
    error: () => conversationId,
    ready: (c) => c?.title ?? conversationId,
  });
  return (
    <Line className="gap-xs">
      <Fill>
        <Text variant="body">
          {origin === "agent" ? "Made by an agent in " : ""}
          {title ?? "…"}
        </Text>
      </Fill>
      <OpenConversationButton conversationId={conversationId} />
    </Line>
  );
}

/** The images it was made from, and the rest of its batch. */
function Lineage({
  image,
  request,
}: {
  image: GeneratedImageRow;
  request: ImageRequestRow | undefined;
}): ReactNode {
  const batch = useLive(generatedImages, {
    where: { requestId: image.requestId },
  });
  const references = request?.references ?? [];
  return foldResource(batch, {
    loading: () => null,
    error: (error) => (
      <ViewerDetailsSection title="Lineage">
        <ResourceErrorInline
          variant="inline"
          subject="the batch"
          error={error}
          refetch={batch.refetch}
        />
      </ViewerDetailsSection>
    ),
    ready: (rows) => {
      const siblings = rows
        .filter((r) => r.id !== image.id)
        .sort((a, b) => a.index - b.index);
      if (siblings.length === 0 && references.length === 0) return null;
      return <LineageRows references={references} siblings={siblings} />;
    },
  });
}

function LineageRows({
  references,
  siblings,
}: {
  references: readonly ImageReference[];
  siblings: readonly GeneratedImageRow[];
}): ReactNode {
  return (
    <ViewerDetailsSection title="Lineage">
      {references.length === 0 ? null : (
        <ViewerDetailsRow label="Made from">
          <Cluster gap="2xs">
            {references.map((ref) => (
              <SmallPicture key={ref.id} reference={ref} />
            ))}
          </Cluster>
        </ViewerDetailsRow>
      )}
      {siblings.length === 0 ? null : (
        <ViewerDetailsRow label="Same batch">
          <Cluster gap="2xs">
            {siblings.map((r) => (
              <SmallPicture
                key={r.id}
                reference={{ kind: "image", id: r.id }}
              />
            ))}
          </Cluster>
        </ViewerDetailsRow>
      )}
    </ViewerDetailsSection>
  );
}
