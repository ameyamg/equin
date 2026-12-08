import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { imageModelCatalogServed } from "./internal/catalog";

export { ImageGen } from "./internal/contribution";
export type {
  ImageProvider,
  ImageProviderInput,
  ProviderError,
  ProviderImage,
  ProviderRequest,
  ProviderResult,
  ProviderSlot,
  ProviderState,
  ReferenceImage,
} from "./internal/contribution";
export {
  ImageProviderContractError,
  UnknownImageModelError,
  generateImages,
  imageProviders,
  resolveImageModel,
} from "./internal/registry";
export type {
  GeneratedImage,
  GeneratedSlot,
  GenerationResult,
  ImageGenerationRequest,
} from "./internal/registry";

export default {
  description:
    "The image-provider contract: ImageGen.Provider (an open set — each provider's id, label, the auth account it calls with, its curated models as data and its generate), imageProviders() / resolveImageModel(id) / generateImages(request, signal) — the one generation path: fit checked before the paid call, a batch answering exactly count slots (each image made, or its own failure — a partial batch keeps what it made), a whole-request failure a discriminated ProviderError, and both carrying what the provider billed — and the image-gen.models live catalog, fixed for the process. Models carry their sizes per preset, quality knob as their pricing's shape, max count, max references and transparency; the cost estimate and fit check are pure core functions shared with the web.",
  contributions: [...imageModelCatalogServed.declare],
} satisfies ServerPluginDefinition;
