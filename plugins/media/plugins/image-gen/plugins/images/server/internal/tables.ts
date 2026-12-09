import { sql } from "drizzle-orm";
import { check, index } from "drizzle-orm/pg-core";
import {
  defineEntity,
  defaultNow,
} from "@plugins/infra/plugins/entities/server";
import { generatedImagesEntityRef, imageRequestsEntityRef } from "../../core";

// The fields live in `core/internal/entity.ts`. Ids are app-minted (`igr-…`,
// `img-…`). `conversationId` is a soft reference (text, no FK): a record of
// what a conversation made outlives it, and a conversation of another
// database (a worktree's) is never this one's to check.
//
// Indexes, each a read of the collections:
//   • requests (conversationId, createdAt) — a conversation's history strip,
//     and the origin rule's "does it hold a studio request" probe.
//   • requests (createdAt) — the month's spend.
//   • images (createdAt) — the gallery, newest first; (origin, createdAt) its
//     Mine / From agents sources; (conversationId, createdAt) a
//     conversation's images; (requestId, index) a request's batch;
//     (comparisonId, comparisonIndex, index) a comparison's variants, and
//     its requests the same on the requests table.
const imageRequests = defineEntity(imageRequestsEntityRef, {
  primaryKey: "id",
  columns: {
    createdAt: { default: defaultNow() },
  },
  indexes: (t) => [
    index("image_gen_requests_by_conv_idx").on(t.conversationId, t.createdAt),
    index("image_gen_requests_created_idx").on(t.createdAt),
    index("image_gen_requests_by_comparison_idx").on(
      t.comparisonId,
      t.comparisonIndex,
    ),
  ],
});
export const _imageGenRequests = imageRequests.table;

const generatedImages = defineEntity(generatedImagesEntityRef, {
  primaryKey: "id",
  columns: {
    createdAt: { default: defaultNow() },
    requestId: {
      references: {
        column: () => _imageGenRequests.id,
        onDelete: "cascade",
      },
    },
  },
  indexes: (t) => [
    index("image_gen_images_created_idx").on(t.createdAt),
    index("image_gen_images_origin_idx").on(t.origin, t.createdAt),
    index("image_gen_images_by_conv_idx").on(t.conversationId, t.createdAt),
    index("image_gen_images_by_request_idx").on(t.requestId, t.index),
    index("image_gen_images_by_comparison_idx").on(
      t.comparisonId,
      t.comparisonIndex,
      t.index,
    ),
    // A trashed image always names its ledger entry, and only a trashed one.
    check(
      "image_gen_images_trash_ck",
      sql`(${t.deletedAt} IS NULL) = (${t.trashEntryId} IS NULL)`,
    ),
  ],
});
export const _imageGenImages = generatedImages.table;
export const imageGenRequestsEntity = imageRequests;
export const imageGenImagesEntity = generatedImages;
