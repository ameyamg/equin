import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { imageModelCatalogServed } from "./internal/catalog";

export { ImageGen, ImageProviderList } from "./internal/contribution";
export type {
  CollectRequest,
  ImageProvider,
  ImageProviderInput,
  ProviderError,
  ProviderHandoff,
  ProviderImage,
  ProviderRequest,
  ProviderResult,
  ProviderSlot,
  ProviderState,
  ProviderTicket,
  ReferenceImage,
} from "./internal/contribution";
export {
  ImageProviderContractError,
  UnknownImageModelError,
  collectImages,
  generateImages,
  imageProviders,
  resolveImageModel,
} from "./internal/registry";
export type {
  GeneratedImage,
  GeneratedSlot,
  GenerationHandoff,
  GenerationResult,
  ImageCollectRequest,
  ImageGenerationRequest,
} from "./internal/registry";

export default {
  description:
    "The image-provider contract: ImageGen.Provider (an open set — each provider's id, label, the auth account it calls with, its curated models as data and its generate), imageProviders() / resolveImageModel(id) / generateImages(request, signal) — the one generation path: fit checked before the paid call, a batch answering exactly count slots (each image made, or its own failure — a partial batch keeps what it made), a whole-request failure a discriminated ProviderError, and both carrying what the provider billed; or a handoff (a provider still making the images, with no way to be waited on: a flat-JSON ticket and a delay) that collectImages(request, signal) asks about again through the provider's collect — and the image-gen.models live catalog, fixed for the process. Models carry their sizes per aspect ratio (a subset of the closed ASPECT_RATIOS), quality knob as their pricing's shape, max count, max references and transparency; the cost estimate and fit check are pure core functions shared with the web.",
  contributions: [...imageModelCatalogServed.declare],
} satisfies ServerPluginDefinition;
