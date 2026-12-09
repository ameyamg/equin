import {
  defineDataViewSources,
  defineItemActions,
} from "@plugins/primitives/plugins/data-view/web";
import type { GeneratedImageRow } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

/**
 * What the gallery hands its source: nothing — the source reads its own
 * images. A named shape so a source's props say whose surface it feeds.
 */
export type GalleryHostProps = Record<string, never>;

/**
 * The gallery's source: every image (`image-gen.images`), one source whose
 * views — All, Mine, From agents, Trash — are filters over it.
 */
export const GallerySources = defineDataViewSources<GalleryHostProps>();

/**
 * Per-image actions on every gallery tile, live or trashed: the primary
 * (Iterate, or Restore on a trashed tile), Remix, Use as reference, Move to
 * trash, Delete permanently — each rendering null on the kind of row it does
 * not act on.
 */
export const ImageTileActions = defineItemActions<GeneratedImageRow>();
