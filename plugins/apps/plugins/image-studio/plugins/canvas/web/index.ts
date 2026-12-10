import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { canvasPane } from "./panes";
import { CopyImageIdAction, imagePeekPane } from "./peek-pane";
import { BackToGallery } from "./components/back-to-gallery";

export { canvasPane } from "./panes";
export { imagePeekPane } from "./peek-pane";
export { StudioGallery } from "./internal/studio-gallery";
export { viewerParam } from "./internal/viewer-param";
export { useRemix } from "./internal/use-remix";
export type { Remix } from "./internal/use-remix";
export { useGenerationBlocked, useModelAccess } from "./internal/model-access";
export type {
  GenerationBlocked,
  ModelAccess,
  ProviderAccess,
} from "./internal/model-access";
export { useTrashImage } from "./internal/use-trash-image";
export {
  usePurgeImage,
  useRestoreImage,
} from "./internal/use-trashed-image-actions";
export { useModelLabel } from "./internal/use-model-label";
export { formatDuration, formatUsd, qualityWord } from "./internal/format";
export { StudioPicture } from "./components/studio-picture";
export {
  ModelPairSchema,
  findCatalogModel,
  labelIsShared,
  madeBy,
  pairColour,
  pairKey,
  pairLabel,
  pairsOfModel,
  selectionLabel,
} from "./internal/pairs";
export type { CatalogModel, ModelPair } from "./internal/pairs";
export {
  PairSwatch,
  PairTag,
  pairNames,
  usePairNames,
} from "./components/pair-tag";
export type { PairNames } from "./components/pair-tag";
export {
  billedOf,
  billedWords,
  useComparisonBilled,
  useRequestBilled,
} from "./internal/use-billed";
export type { Billed } from "./internal/use-billed";
export { ModelMark } from "./components/model-mark";
export { SmallPicture } from "./components/small-picture";
export type { StudioPictureProps } from "./components/studio-picture";
export type { GeneratedImageRow, ImageRequestRow } from "./internal/types";

export default {
  description:
    "Image Studio's canvas and its image pieces: the image peek pane (/images/image/:imageId — one generated image beside whatever named it: the picture, opening the viewer, and its details; a header button copies its id; Expand is its canvas), the canvas pane (/images/canvas/:requestId;image;open — the request's images large on a stage, the focused one ringed — a comparison one column per (model, quality) pair, continued only from the result the user picks; its prompt and settings; the Studio thread's requests as a strip of steps, a new one taking the stage; the thread beside it, or an empty composer whose first send starts it about the request; ← Gallery and Esc back), StudioGallery (the image viewer every Studio picture opens — the open image held in the pane's `;open` (viewerParam), so it is a link — extended with Copy id, Iterate — the image's canvas, focused on it — Remix — the same prompt, model and settings as a new request, toasted with Open, drawn disabled with why while the Studio cannot generate — Move to trash, and an Info panel: prompt, conversation, settings, the account billed, lineage; a trashed image offers Restore and Delete permanently instead, its Info marked In the trash), useRestoreImage / usePurgeImage (the one restore and confirmed-purge paths of a trashed image, shared with the gallery's tiles), StudioPicture (one generated image: sheened while made, its bytes once ready, why in words when it failed), useRemix (blocked, with why, while the Studio cannot generate), the generation read every making surface shares — useModelAccess (the catalog beside auth's state and the default model, and whether this host can generate — not on a host without the computer, the generate endpoint being needsMachine, where the catalog's models are listed for show) and useGenerationBlocked (why a making action cannot run now: Remix and Use as reference, disabled with it) — and the (model, quality) pair helpers: the selection's wording (selectionLabel), each pair's colour dot (PairSwatch) and tile tag (PairTag), and a model's mark at a glance (ModelMark: its catalog emoji and short word, 🍌 3).",
  contributions: [
    Pane.Register({ pane: canvasPane }),
    Pane.Register({ pane: imagePeekPane }),
    canvasPane.Actions({ id: "back-to-gallery", component: BackToGallery }),
    imagePeekPane.Actions({ id: "copy-id", component: CopyImageIdAction }),
  ],
  slots: { canvas: canvasPane, imagePeek: imagePeekPane },
} satisfies PluginDefinition;
