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
import { useIsTouch } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { LiveRowsCollection } from "@plugins/network/plugins/live/core";
import {
  generatedImages,
  trashedImages,
  type ImageComparisonId,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  ModelMark,
  PairSwatch,
  PairTag,
  StudioPicture,
  selectionLabel,
  sizeWord,
  useModelLabel,
  billedWords,
  useComparisonBilled,
  usePairNames,
  useRequestBilled,
  type GeneratedImageRow,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import {
  ImageTileActions,
  TrashTileActions,
  type GalleryHostProps,
} from "../slots";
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

/**
 * The model, drawn as its mark ("🍌 3") where a tile's caption carries it
 * (on touch: `useModelPlace`), its full name the mark's tooltip.
 */
const modelCell = (row: Pick<GeneratedImageRow, "model" | "settings">) => (
  <ModelMark modelId={row.model} quality={row.settings.quality} />
);

const overrides = fieldOverrides(generatedImages, {
  prompt: { primary: true },
  model: { cell: modelCell },
});

const MODEL_IN_CAPTION = { model: "line2" } as const;

/**
 * Where a tile draws its model's mark: with a pointer, leading the hover chip
 * at its top-right (the `model` tile action), so the caption draws none; on
 * touch, where that chip is the long-press menu, under the prompt in the
 * caption (shown at rest there).
 */
function useModelPlace(): typeof MODEL_IN_CAPTION | undefined {
  return useIsTouch() ? MODEL_IN_CAPTION : undefined;
}

/**
 * A tile: the picture, an agent's mark at its corner while tiles are big
 * enough for it, and — for a comparison's picture in the Grid — its (model,
 * quality) pair on its bottom-left corner.
 */
function renderTile(
  row: unknown,
  stage: "full" | "dense" | "sheet",
  pairTag: boolean,
): ReactNode {
  const image = row as GeneratedImageRow;
  return (
    <>
      <StudioPicture row={image} compact={stage !== "full"} />
      {image.origin === "agent" && stage !== "sheet" ? (
        <span className="studio-agent-badge" title="Made by an agent">
          {/* The mockup's `.badge .ms`: a 14px glyph in the 22px badge. */}
          <Icon icon={agentIcon} className="size-3.5" />
        </span>
      ) : null}
      {pairTag && stage === "full" && image.comparisonId !== null ? (
        <PairTag
          modelId={image.model}
          quality={image.settings.quality}
          index={image.comparisonIndex ?? 0}
        />
      ) : null}
    </>
  );
}

const masonry: MasonryViewOptions = {
  size: { width: "width", height: "height" },
  renderTile: (row, { stage }) => renderTile(row, stage, true),
};

/**
 * The Feed: a request's images are one batch, a comparison's (every
 * variant's) one card with a lane per variant, in the order sent.
 */
const feed: ImageFeedOptions = {
  batchOf: (row) => {
    const image = row as GeneratedImageRow;
    return image.comparisonId ?? image.requestId;
  },
  aspectOf: (row) => {
    const { width, height } = row as GeneratedImageRow;
    return width / height;
  },
  renderTile: (row) => renderTile(row, "full", false),
  renderHeader: (rows) => {
    const images = rows as readonly GeneratedImageRow[];
    const first = images[0]!;
    return first.comparisonId === null ? (
      <BatchHeader first={first} />
    ) : (
      <ComparisonHeader comparisonId={first.comparisonId} images={images} />
    );
  },
  compareInBatch: (a, b) => {
    const x = a as GeneratedImageRow;
    const y = b as GeneratedImageRow;
    return (
      (x.comparisonIndex ?? 0) - (y.comparisonIndex ?? 0) || x.index - y.index
    );
  },
  laneOf: (row) => {
    const image = row as GeneratedImageRow;
    return image.comparisonId === null ? null : image.requestId;
  },
  renderLaneHeader: (rows) => (
    <LaneHeader images={rows as readonly GeneratedImageRow[]} />
  ),
};

/** Over a comparison card: the prompt, then how many variants, images each and what it cost. */
function ComparisonHeader({
  comparisonId,
  images,
}: {
  comparisonId: ImageComparisonId;
  images: readonly GeneratedImageRow[];
}): ReactNode {
  const first = images[0]!;
  const lanes = [...new Map(images.map((i) => [i.requestId, i])).values()];
  const label = selectionLabel(
    lanes.map((i) => ({ modelId: i.model, quality: i.settings.quality })),
    () => "",
  );
  const perLane = Math.max(
    ...lanes.map(
      (l) => images.filter((i) => i.requestId === l.requestId).length,
    ),
  );
  const cost = useComparisonBilled(comparisonId);
  const pending = images.some((i) => i.state === "pending");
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
        {label} · {perLane} each · {sizeWord(sizeOf(first))}
        {billedWords(cost) === null ? "" : ` · ${billedWords(cost)}`}
        {pending ? " · generating…" : ""}
      </Text>
    </div>
  );
}

/** Over a comparison lane: its pair's dot and name, its account, what it cost. */
function LaneHeader({
  images,
}: {
  images: readonly GeneratedImageRow[];
}): ReactNode {
  const first = images[0]!;
  const names = usePairNames(first.model, first.settings.quality);
  const cost = useRequestBilled(first.requestId);
  return (
    <div className="studio-feed-lane-head">
      <PairSwatch index={first.comparisonIndex ?? 0} />
      <Text variant="caption" className="truncate">
        {names.label}
      </Text>
      {names.account === null ? null : (
        <Text variant="caption" tone="faint" className="whitespace-nowrap">
          {names.account}
        </Text>
      )}
      <Fill />
      {billedWords(cost) === null ? null : (
        <Text variant="caption" tone="faint" className="font-mono">
          {billedWords(cost)}
        </Text>
      )}
    </div>
  );
}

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
    const place = useModelPlace();
    return render<GeneratedImageRow>({
      source: scope,
      overrides,
      place,
      itemActions: ImageTileActions,
      viewOptions: { masonry, "image-feed": feed },
      emptyState,
      // The zoom as a slider in the toolbar itself (the setting's inline
      // form), after Filter and Sort, next to Grid / Feed.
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

/** One image in the trash: a gallery row, plus when it was trashed and its ledger entry. */
export type TrashedImageRow =
  typeof trashedImages extends LiveRowsCollection<infer R> ? R : never;

/** The trash, most recently trashed first: the same tiles, Restore and Delete permanently on each. */
const trashSource = liveDataSource(trashedImages, {
  surface: GALLERY_VIEW,
  searchable: ["prompt"],
  unscoped: {
    reason:
      "image records declare no custom-column scope: a gallery is pictures, its columns are the image's own",
  },
});

const trashOverrides = fieldOverrides(trashedImages, {
  prompt: { primary: true },
  model: { cell: modelCell },
});

export function TrashSource({ render }: DataViewSourceProps<GalleryHostProps>) {
  const place = useModelPlace();
  return render<TrashedImageRow>({
    source: trashSource,
    overrides: trashOverrides,
    place,
    itemActions: TrashTileActions,
    viewOptions: { masonry },
    emptyState:
      "The trash is empty. An image moved to the trash waits here for 30 days before it is deleted for good.",
    promotedSettings: ["data-view.masonry-zoom"],
    footnote: <div className="studio-dock-room" aria-hidden />,
  });
}
