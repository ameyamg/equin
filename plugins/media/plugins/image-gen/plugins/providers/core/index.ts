// Web-safe half of the image-provider contract: models and settings as data,
// the pure cost estimate and fit check, and the live model catalog. Providers
// contribute — and consumers generate — through `server/`.
export {
  ASPECT_RATIOS,
  DEFAULT_ASPECT_RATIO,
  ImageModelIdSchema,
  ImageModelSchema,
  ImageModelSpecSchema,
  ImageModelsSchema,
  ImagePricingSchema,
  ImageProviderIdSchema,
  InvalidImageModelIdError,
  QUALITIES,
  aspectValue,
  imageModelId,
  modelAspectRatios,
  modelPixels,
  modelQualities,
  parseImageModelId,
} from "./internal/model";
export type {
  AspectRatio,
  ImageModel,
  ImageModelId,
  ImageModelSpec,
  ImagePricing,
  ImageProviderId,
  Pixels,
  Quality,
} from "./internal/model";
export {
  GenerationSettingsSchema,
  ImageRequestMisfitError,
  assertRequestFits,
  closestAspectRatio,
  defaultSettings,
  estimateCostUsd,
  fitSettings,
  requestMisfits,
} from "./internal/settings";
export type {
  CostEstimate,
  GenerationSettings,
  RequestShape,
} from "./internal/settings";
export {
  ImageModelCatalogSchema,
  ImageProviderEntrySchema,
  imageModelCatalog,
} from "./internal/catalog";
export type { ImageModelCatalog, ImageProviderEntry } from "./internal/catalog";
