import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { canvasPane } from "./panes";
import { BackToGallery } from "./components/back-to-gallery";

export { canvasPane } from "./panes";
export { StudioGallery } from "./internal/studio-gallery";
export { useRemix } from "./internal/use-remix";
export { useModelLabel } from "./internal/use-model-label";
export {
  formatDuration,
  formatUsd,
  qualityWord,
  sizeWord,
} from "./internal/format";
export { StudioPicture } from "./components/studio-picture";
export { SmallPicture } from "./components/small-picture";
export type { StudioPictureProps } from "./components/studio-picture";
export type { GeneratedImageRow, ImageRequestRow } from "./internal/types";

export default {
  description:
    "Image Studio's canvas and its image pieces: the canvas pane (/images/canvas/:requestId;image — the request's images large on a stage, the focused one ringed; its prompt and settings; the Studio thread's requests as a strip of steps, a new one taking the stage; the thread beside it, or an empty composer whose first send starts it about the request; ← Gallery and Esc back), StudioGallery (the image viewer every Studio picture opens, extended with Iterate — the image's canvas, focused on it — Remix — the same prompt, model and settings as a new request, toasted with Open — and an Info panel: prompt, conversation, settings, lineage), StudioPicture (one generated image: sheened while made, its bytes once ready, why in words when it failed) and useRemix.",
  contributions: [
    Pane.Register({ pane: canvasPane }),
    canvasPane.Actions({ id: "back-to-gallery", component: BackToGallery }),
  ],
  slots: { canvas: canvasPane },
} satisfies PluginDefinition;
