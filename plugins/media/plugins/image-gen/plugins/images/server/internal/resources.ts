import { isNotNull, isNull } from "drizzle-orm";
import {
  serveCollection,
  serveValue,
} from "@plugins/network/plugins/live/server";
import { Attachments } from "@plugins/infra/plugins/attachments/server";
import { db } from "@plugins/database/server";
import { getConfig } from "@plugins/config_v2/server";
import {
  generatedImageAttachmentLinks,
  generatedImages,
  imageGenConfig,
  imageGenSpend,
  imageRequestAttachmentLinks,
  imageRequests,
  trashedImages,
} from "../../core";
import { _imageGenImages, _imageGenRequests } from "./tables";
import {
  generatedImageAttachments,
  imageRequestAttachments,
} from "./schema-attachments";
import { monthSpendUsd } from "./store";

/** `image-gen.images` over `image_gen_images`: every row field a column, the trashed ones out. */
export const generatedImagesServed = serveCollection(generatedImages, {
  from: _imageGenImages,
  where: isNull(_imageGenImages.deletedAt),
});

/** `image-gen.trashed-images`: the same table, only the trashed rows. */
export const trashedImagesServed = serveCollection(trashedImages, {
  from: _imageGenImages,
  where: isNotNull(_imageGenImages.deletedAt),
});

/** `image-gen.requests` over `image_gen_requests`. */
export const imageRequestsServed = serveCollection(imageRequests, {
  from: _imageGenRequests,
});

const imageLinksServed = serveCollection(generatedImageAttachmentLinks, {
  from: generatedImageAttachments.table,
});
const requestLinksServed = serveCollection(imageRequestAttachmentLinks, {
  from: imageRequestAttachments.table,
});

/**
 * A month's spend: recomputed on every write to the requests (the change
 * feed) and, through `notify`, when the budget config changes (the plugin's
 * `onReady` watches it).
 */
export const imageGenSpendServed = serveValue(imageGenSpend, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [_imageGenRequests],
    reason: "the month's spend sums its requests' costs and estimates",
  },
  loader: async ({ month }) => ({
    month,
    spentUsd: await monthSpendUsd(db, month),
    budgetUsd: getConfig(imageGenConfig).monthlyBudgetUsd,
  }),
});

export const imageGenResourceContributions = [
  ...generatedImagesServed.declare,
  ...trashedImagesServed.declare,
  ...imageRequestsServed.declare,
  ...imageGenSpendServed.declare,
  ...imageLinksServed.declare,
  ...requestLinksServed.declare,
  Attachments.Link({
    link: generatedImageAttachments,
    served: imageLinksServed,
  }),
  Attachments.Link({
    link: imageRequestAttachments,
    served: requestLinksServed,
  }),
];
