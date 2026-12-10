// Image records, web-safe half: the ids, the two tables' fields, the gallery
// and request collections, the monthly spend, the config, and the endpoints
// the Studio writes through. Generation itself is `server/` (and the
// `generate_image` tool, `machine/`).
export { igcIdKind, igrIdKind, imgIdKind } from "./internal/id-kinds";
export { IMAGE_REQUEST_SUBJECT_KIND } from "./internal/subject";
export type {
  ImageComparisonId,
  ImageId,
  ImageRequestId,
} from "./internal/id-kinds";
export {
  IMAGE_ORIGINS,
  IMAGE_REQUEST_STATES,
  IMAGE_STATES,
  ImageReferenceSchema,
  ImageReferencesSchema,
  ImageRequestErrorSchema,
  IMAGE_TRASH_SOURCE,
  MAX_IMAGE_REFERENCES,
  StoredProviderStateSchema,
  generatedImageAttachmentLinksEntityRef,
  generatedImageFields,
  generatedImagesEntityRef,
  imageRequestAttachmentLinksEntityRef,
  imageRequestFields,
  imageRequestsEntityRef,
} from "./internal/entity";
export type {
  ImageOrigin,
  ImageReference,
  ImageRequestError,
  ImageRequestState,
  ImageState,
} from "./internal/entity";
export {
  IMAGE_GEN_SPEND_MONTH,
  ImageGenSpendSchema,
  SpendMonthSchema,
  generatedImageAttachmentLinks,
  generatedImages,
  imageGenSpend,
  imageRequestAttachmentLinks,
  imageRequests,
  spendMonthOf,
  spendMonthRange,
} from "./internal/live";
export type { ImageGenSpend } from "./internal/live";
export {
  DEFAULT_MONTHLY_BUDGET_USD,
  DEFAULT_PREFERRED_MODELS,
  imageGenConfig,
} from "./internal/config";
export {
  ImagePromptSchema,
  ImageVariantSchema,
  MAX_COMPARISON_VARIANTS,
  MAX_IMAGES_PER_REQUEST,
  MAX_IMAGE_PROMPT_CHARS,
  attachImageRequestEndpoint,
  createImageRequestEndpoint,
  trashGeneratedImageEndpoint,
} from "./internal/endpoints";
export {
  describeRequestError,
  preferredModelMisses,
  resolvePreferredModel,
} from "./internal/words";
export type { PreferredModel } from "./internal/words";
export {
  GENERATE_IMAGE_TOOL,
  GenerateImageAnswerSchema,
  formatGenerateImageAnswer,
  readGenerateImageAnswer,
} from "./internal/tool-answer";
export type {
  GenerateImageAnswer,
  ReadGenerateImageAnswer,
} from "./internal/tool-answer";
