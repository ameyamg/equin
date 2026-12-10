import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { DataViewSlots } from "@plugins/primitives/plugins/data-view/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { ThemeEngine } from "@plugins/ui/plugins/theme-engine/web";
import { studioComposerTheme } from "./internal/composer-theme";
import { galleryPane } from "./panes";
import { GallerySources, ImageTileActions } from "./slots";
import { ImageFeedView } from "./components/feed-view";
import { ImagesSource, imagesSource } from "./components/gallery-sources";
import {
  PrimaryTileAction,
  PurgeTileAction,
  RemixTileAction,
  TrashTileAction,
  UseAsReferenceTileAction,
} from "./components/tile-actions";

export { galleryPane } from "./panes";
export { IMAGE_FEED_TYPE } from "./components/feed-view";
export type { ImageFeedOptions } from "./components/feed-view";

export default {
  description:
    "Image Studio's gallery (/images): every generated image as one live DataView over ONE source, image-gen.images — its views are filters over it: All, Mine (origin is studio), From agents (origin is agent) and Trash (trashed is true, most recently trashed first), each a tab with its live count and its own Grid (masonry, zoomable from large tiles to a contact sheet, ⌘-scroll or the Thumbnail size slider) or Feed (the image-feed view type: each request's prompt and facts over its images in one justified row, a comparison one card with a lane per (model, quality) pair); + adds a view, its filter, type and layout picked in its settings; a Grid / Feed toggle in the toolbar, prompt search. One tile-action set answering by row: on a live image Iterate (primary), Remix, Use as reference and Move to trash (undoable from its toast); on a trashed one Restore (primary) and Delete permanently (confirmed); a picture opens the Studio viewer. The floating prompt bar generates directly (format — the aspect ratio, each drawn as its shape —, count and the model menu — models grouped by the account that bills them, a click picking one, a box adding it to a comparison, a hover submenu ticking qualities; the selection a set of (model, quality) pairs, remembered on the device, ×n images each; reference images uploaded or taken from a tile; the estimate — by account for a comparison — and the month's spend against the budget) and opens the new request's canvas. The images show whatever the Studio can make; only the dock depends on it — the prompt bar, a pill linking each catalog provider's row in Settings → Accounts while no image model is connected, or, where it cannot generate (the live demo), the prompt bar disabled, its field saying why. An empty gallery asks What should we make? with suggestions (the connect screen with no model connected). No test model is ever offered.",
  contributions: [
    // The prompt bar's compact pills (the mockup's `.pill`), worn by it alone.
    ThemeEngine.SubTheme(studioComposerTheme),
    Pane.Register({ pane: galleryPane }),
    DataViewSlots.View({
      type: "image-feed",
      companion: true,
      title: "Feed",
      icon: symbol("view-agenda"),
      loadingVariant: "cards",
      loadingCount: 6,
      component: ImageFeedView,
    }),
    GallerySources({
      source: imagesSource,
      title: "Images",
      icon: symbol("imagesmode"),
      views: ["masonry", "image-feed"],
      component: ImagesSource,
    }),
    ImageTileActions({
      id: "primary",
      zone: "primary",
      component: PrimaryTileAction,
    }),
    ImageTileActions({ id: "remix", component: RemixTileAction }),
    ImageTileActions({ id: "reference", component: UseAsReferenceTileAction }),
    ImageTileActions({ id: "trash", component: TrashTileAction }),
    ImageTileActions({ id: "purge", component: PurgeTileAction }),
  ],
  slots: {
    gallery: galleryPane,
    sources: GallerySources,
    "tile-actions": ImageTileActions,
  },
} satisfies PluginDefinition;
