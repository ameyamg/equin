import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { DataViewSlots } from "@plugins/primitives/plugins/data-view/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { galleryPane } from "./panes";
import { GallerySources, ImageTileActions } from "./slots";
import { ImageFeedView } from "./components/feed-view";
import {
  AgentsSource,
  AllSource,
  MineSource,
} from "./components/gallery-sources";
import {
  IterateTileAction,
  RemixTileAction,
  UseAsReferenceTileAction,
} from "./components/tile-actions";

export { galleryPane } from "./panes";
export { IMAGE_FEED_TYPE } from "./components/feed-view";
export type { ImageFeedOptions } from "./components/feed-view";

export default {
  description:
    "Image Studio's gallery (/images): every generated image as one live DataView over image-gen.images — All, Mine (made in the Studio) and From agents (an agent's generate_image), each a tab with its count and its own Grid (masonry, zoomable from large tiles to a contact sheet, ⌘-scroll or the Thumbnail size slider) or Feed (the image-feed view type: each request's prompt and facts over its images in one justified row), a Grid / Feed toggle in the toolbar, prompt search; Iterate (primary), Remix and Use as reference on every tile; a picture opens the Studio viewer. The floating prompt bar generates directly (size, quality, count and model — grouped by family — remembered on the device; reference images uploaded or taken from a tile; the estimate and the month's spend against the budget in its tooltip) and opens the new request's canvas. An empty gallery asks What should we make? with suggestions; with no image model connected, a connect screen links each catalog provider's row in Settings → Accounts (the free test model offered to a developer only).",
  contributions: [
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
    ImageTileActions({
      id: "iterate",
      zone: "primary",
      component: IterateTileAction,
    }),
    ImageTileActions({ id: "remix", component: RemixTileAction }),
    ImageTileActions({ id: "reference", component: UseAsReferenceTileAction }),
  ],
  slots: {
    gallery: galleryPane,
    sources: GallerySources,
    "tile-actions": ImageTileActions,
  },
} satisfies PluginDefinition;
