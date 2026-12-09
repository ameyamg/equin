import {
  serveCollection,
  serveValue,
} from "@plugins/network/plugins/live/server";
import { Attachments } from "@plugins/infra/plugins/attachments/server";
import { db } from "@plugins/database/server";
import { getConfig } from "@plugins/config_v2/server";
import { trashableServe } from "@plugins/infra/plugins/trash/server";
import {
  generatedImageAttachmentLinks,
  generatedImages,
  imageGenConfig,
  imageGenSpend,
  imageRequestAttachmentLinks,
  imageRequests,
} from "../../core";
import { _imageGenImages, _imageGenRequests } from "./tables";
import {
  generatedImageAttachments,
  imageRequestAttachments,
} from "./schema-attachments";
import { monthSpendUsd } from "./store";

/**
 * `image-gen.images` over `image_gen_images`: every row field a column but
 * `trashed`, the trashed ones out unless a read asks about `trashed`.
 */
export const generatedImagesServed = serveCollection(generatedImages, {
  from: _imageGenImages,
  ...trashableServe({ deletedAt: _imageGenImages.deletedAt }),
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
