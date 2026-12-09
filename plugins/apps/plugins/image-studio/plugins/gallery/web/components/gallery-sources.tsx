import type { ReactNode } from "react";
import {
  defineDataView,
  fieldOverrides,
  liveDataSource,
  type DataViewSourceProps,
} from "@plugins/primitives/plugins/data-view/web";
import type { MasonryViewOptions } from "@plugins/primitives/plugins/data-view/plugins/masonry/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { generatedImages } from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  StudioPicture,
  sizeWord,
  useModelLabel,
  type GeneratedImageRow,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import { ImageTileActions, type GalleryHostProps } from "../slots";
import type { ImageFeedOptions } from "./feed-view";
import { SuggestionsEmptyState } from "./suggestions";

/** The gallery's one surface: its views are `config/apps/image-studio/gallery/image-studio.gallery.jsonc`. */
export const GALLERY_VIEW = defineDataView("image-studio.gallery");

const agentIcon = symbol("auto-awesome");

/**
 * Every generated image, newest first, as a live window: sort, filter and the
 * prompt search run in SQL, a new image (pending first, then made) reaches the
 * window through the images' change feed.
 */
const imagesSource = liveDataSource(generatedImages, {
  surface: GALLERY_VIEW,
  searchable: ["prompt"],
  unscoped: {
    reason:
      "image records declare no custom-column scope: a gallery is pictures, its columns are the image's own",
  },
});

const SCOPES = {
  all: imagesSource,
  mine: imagesSource.scoped({ where: { origin: "studio" } }),
  agents: imagesSource.scoped({ where: { origin: "agent" } }),
};

const overrides = fieldOverrides(generatedImages, {
  prompt: { primary: true },
});

/** A tile: the picture, an agent's mark at its corner while tiles are big enough for it. */
function renderTile(
  row: unknown,
  stage: "full" | "dense" | "sheet",
): ReactNode {
  const image = row as GeneratedImageRow;
  return (
    <>
      <StudioPicture row={image} compact={stage !== "full"} />
      {image.origin === "agent" && stage !== "sheet" ? (
        <span className="studio-agent-badge" title="Made by an agent">
          <Icon icon={agentIcon} />
        </span>
      ) : null}
    </>
  );
}

const masonry: MasonryViewOptions = {
  size: { width: "width", height: "height" },
  renderTile: (row, { stage }) => renderTile(row, stage),
};

const feed: ImageFeedOptions = {
  batchOf: (row) => (row as GeneratedImageRow).requestId,
  aspectOf: (row) => {
    const { width, height } = row as GeneratedImageRow;
    return width / height;
  },
  renderTile: (row) => renderTile(row, "full"),
  renderHeader: (rows) => <BatchHeader first={rows[0] as GeneratedImageRow} />,
  compareInBatch: (a, b) =>
    (a as GeneratedImageRow).index - (b as GeneratedImageRow).index,
};

/** Over a Feed batch: the request's prompt, then its model and size. */
function BatchHeader({ first }: { first: GeneratedImageRow }): ReactNode {
  const model = useModelLabel(first.model);
  return (
    <div className="studio-feed-head">
      <Fill>
        <Text variant="body">{first.prompt}</Text>
      </Fill>
      <Text
        variant="caption"
        tone="faint"
        className="font-mono whitespace-nowrap"
      >
        {first.origin === "agent" ? "agent · " : ""}
        {model} · {sizeWord(sizeOf(first))}
        {first.state === "pending" ? " · generating…" : ""}
      </Text>
    </div>
  );
}

function sizeOf(row: GeneratedImageRow): "square" | "landscape" | "portrait" {
  if (row.width === row.height) return "square";
  return row.width > row.height ? "landscape" : "portrait";
}

function source(
  scope: (typeof SCOPES)[keyof typeof SCOPES],
  emptyState: ReactNode,
) {
  return function GallerySource({
    render,
  }: DataViewSourceProps<GalleryHostProps>) {
    return render<GeneratedImageRow>({
      source: scope,
      overrides,
      itemActions: ImageTileActions,
      viewOptions: { masonry, "image-feed": feed },
      emptyState,
      // The zoom as a toolbar control of its own, beside Filter and Sort.
      promotedSettings: ["data-view.masonry-zoom"],
      // Room under the last tiles for the floating prompt bar.
      footnote: <div className="studio-dock-room" aria-hidden />,
    });
  };
}

export const AllSource = source(SCOPES.all, <SuggestionsEmptyState />);
export const MineSource = source(SCOPES.mine, <SuggestionsEmptyState />);
export const AgentsSource = source(
  SCOPES.agents,
  "No image from an agent yet. An agent makes one with its image tool, and it lands here.",
);
