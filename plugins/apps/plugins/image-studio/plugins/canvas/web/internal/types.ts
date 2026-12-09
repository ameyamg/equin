import type { LiveRowsCollection } from "@plugins/network/plugins/live/core";
import type {
  generatedImages,
  imageRequests,
} from "@plugins/media/plugins/image-gen/plugins/images/core";

/** One generated image, as the gallery and the canvas read it. */
export type GeneratedImageRow =
  typeof generatedImages extends LiveRowsCollection<infer R> ? R : never;

/** One request (batch), as the canvas and the viewer's details read it. */
export type ImageRequestRow =
  typeof imageRequests extends LiveRowsCollection<infer R> ? R : never;
