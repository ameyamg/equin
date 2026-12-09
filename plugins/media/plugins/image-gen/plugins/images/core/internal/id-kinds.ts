import { defineIdKind, type IdOf } from "@plugins/ids/core";

/**
 * One generation request — the batch one call made (`image_gen_requests.id`).
 * Stamped (`igr-<epoch>-<6>`), so an agent can cite it.
 */
export const igrIdKind = defineIdKind({
  prefix: "igr",
  label: "Image request",
});
export type ImageRequestId = IdOf<typeof igrIdKind>;

/**
 * One generated image (`image_gen_images.id`). Stamped (`img-<epoch>-<6>`): an
 * agent passes it back in `references` to continue from it.
 */
export const imgIdKind = defineIdKind({
  prefix: "img",
  label: "Generated image",
});
export type ImageId = IdOf<typeof imgIdKind>;

/**
 * One comparison: the requests one Studio send made, one per (model, quality)
 * pair, from the same prompt and settings (`image_gen_requests.comparisonId`).
 * No row of its own — the requests sharing it are the comparison.
 */
export const igcIdKind = defineIdKind({
  prefix: "igc",
  label: "Image comparison",
});
export type ImageComparisonId = IdOf<typeof igcIdKind>;
