import {
  defineDataViewSources,
  defineItemActions,
} from "@plugins/primitives/plugins/data-view/web";
import type { GeneratedImageRow } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import type { TrashedImageRow } from "./components/gallery-sources";

/**
 * What the gallery hands its sources: nothing — each source reads its own
 * images. A named shape so a source's props say whose surface it feeds.
 */
export type GalleryHostProps = Record<string, never>;

/**
 * The gallery's sources: All, Mine (made in the Studio) and From agents (made
 * by an agent's generate_image), each config row binding to one by `source`.
 */
export const GallerySources = defineDataViewSources<GalleryHostProps>();

/** Per-image actions on every gallery tile: Iterate (the primary), Remix, Use as reference, Move to trash. */
export const ImageTileActions = defineItemActions<GeneratedImageRow>();

/** Per-image actions on a Trash tile: Restore (the primary) and Delete permanently. */
export const TrashTileActions = defineItemActions<TrashedImageRow>();
