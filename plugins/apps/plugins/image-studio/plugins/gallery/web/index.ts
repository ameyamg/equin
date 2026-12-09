import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { DataViewSlots } from "@plugins/primitives/plugins/data-view/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { ThemeEngine } from "@plugins/ui/plugins/theme-engine/web";
import { studioComposerTheme } from "./internal/composer-theme";
import { galleryPane } from "./panes";
import { GallerySources, ImageTileActions, TrashTileActions } from "./slots";
import { ImageFeedView } from "./components/feed-view";
import {
  AgentsSource,
  AllSource,
  MineSource,
  TrashSource,
} from "./components/gallery-sources";
import {
  IterateTileAction,
  ModelTileAction,
  RemixTileAction,
  TrashTileAction,
  UseAsReferenceTileAction,
} from "./components/tile-actions";
import {
  PurgeTileAction,
  RestoreTileAction,
} from "./components/trash-tile-actions";

export { galleryPane } from "./panes";
export { IMAGE_FEED_TYPE } from "./components/feed-view";
export type { ImageFeedOptions } from "./components/feed-view";

export default {
  description:
    "Image Studio's gallery (/images): every generated image as one live DataView over image-gen.images — All, Mine (made in the Studio) and From agents (an agent's generate_image), each a tab with its count and its own Grid (masonry, zoomable from large tiles to a contact sheet, ⌘-scroll or the Thumbnail size slider) or Feed (the image-feed view type: each request's prompt and facts over its images in one justified row, a comparison one card with a lane per (model, quality) pair), a Grid / Feed toggle in the toolbar, prompt search; Iterate (primary), Remix, Use as reference and Move to trash (undoable from its toast) on every tile; a Trash tab (image-gen.trashed-images, most recently trashed first) with Restore and Delete permanently (confirmed) on each tile; a picture opens the Studio viewer. The floating prompt bar generates directly (size, count and the model menu — models grouped by the account that bills them, a click picking one, a box adding it to a comparison, a hover submenu ticking qualities; the selection a set of (model, quality) pairs, remembered on the device, ×n images each; reference images uploaded or taken from a tile; the estimate — by account for a comparison — and the month's spend against the budget) and opens the new request's canvas. An empty gallery asks What should we make? with suggestions; with no image model connected, a connect screen links each catalog provider's row in Settings → Accounts. No test model is ever offered.",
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
      id: "all",
      title: "All",
      icon: symbol("imagesmode"),
      views: ["masonry", "image-feed"],
      component: AllSource,
    }),
    GallerySources({
      id: "mine",
      title: "Mine",
      icon: symbol("person"),
      views: ["masonry", "image-feed"],
      component: MineSource,
    }),
    GallerySources({
      id: "agents",
      title: "From agents",
      icon: symbol("auto-awesome"),
      views: ["masonry", "image-feed"],
      component: AgentsSource,
    }),
    GallerySources({
      id: "trash",
      title: "Trash",
      icon: symbol("delete"),
      views: ["masonry"],
      component: TrashSource,
    }),
    ImageTileActions({
      id: "iterate",
      zone: "primary",
      component: IterateTileAction,
    }),
    ImageTileActions({ id: "model", component: ModelTileAction }),
    ImageTileActions({ id: "remix", component: RemixTileAction }),
    ImageTileActions({ id: "reference", component: UseAsReferenceTileAction }),
    ImageTileActions({ id: "trash", component: TrashTileAction }),
    TrashTileActions({
      id: "restore",
      zone: "primary",
      component: RestoreTileAction,
    }),
    TrashTileActions({ id: "model", component: ModelTileAction }),
    TrashTileActions({ id: "purge", component: PurgeTileAction }),
  ],
  slots: {
    gallery: galleryPane,
    sources: GallerySources,
    "tile-actions": ImageTileActions,
    "trash-tile-actions": TrashTileActions,
  },
} satisfies PluginDefinition;
