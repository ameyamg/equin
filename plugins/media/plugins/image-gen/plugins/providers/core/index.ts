// Web-safe half of the image-provider contract: models and settings as data,
// the pure cost estimate and fit check, and the live model catalog. Providers
// contribute — and consumers generate — through `server/`.
export {
  ImageModelIdSchema,
  ImageModelSchema,
  ImageModelSpecSchema,
  ImageModelsSchema,
  ImagePricingSchema,
  ImageProviderIdSchema,
  InvalidImageModelIdError,
  QUALITIES,
  SIZE_PRESETS,
  imageModelId,
  modelQualities,
  parseImageModelId,
} from "./internal/model";
export type {
  ImageModel,
  ImageModelId,
  ImageModelSpec,
  ImagePricing,
  ImageProviderId,
  Pixels,
  Quality,
  SizePreset,
  UsdBySize,
} from "./internal/model";
export {
  GenerationSettingsSchema,
  ImageRequestMisfitError,
  assertRequestFits,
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
