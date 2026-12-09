import { z } from "zod";
import {
  clockParam,
  liveCollection,
  liveValue,
} from "@plugins/network/plugins/live/core";
import { compositeKey } from "@plugins/network/plugins/live/plugins/query-resource/core";
import { ATTACHMENT_LINKS_MAX } from "@plugins/infra/plugins/attachments/core";
import {
  generatedImageAttachmentLinksEntityRef,
  generatedImagesEntityRef,
  imageRequestAttachmentLinksEntityRef,
  imageRequestsEntityRef,
} from "./entity";

/**
 * Every generated image not in the trash, as a window — the gallery. Newest
 * first. The reads:
 *
 * - All: `useLive(generatedImages)`; Mine / From agents:
 *   `{ where: { origin: "studio" } }` / `{ where: { origin: "agent" } }`;
 * - one conversation's images: `{ where: { conversationId } }`;
 * - one request's (the canvas stage): `{ where: { requestId } }`;
 * - one comparison's, every variant's images: `{ where: { comparisonId } }`;
 * - by id (the viewer's details): `{ ids }` / `{ id }`.
 *
 * A request's pending images are rows of the same collection (`state:
 * "pending"`, its preset's `width` / `height`), so pending tiles need no
 * second source.
 */
export const generatedImages = liveCollection("image-gen.images", {
  from: generatedImagesEntityRef,
  pick: [
    "state",
    "prompt",
    "model",
    "provider",
    "origin",
    "conversationId",
    "requestId",
    "comparisonId",
    "createdAt",
    "costUsd",
    "width",
    "height",
  ],
  carry: {
    pick: [
      "id",
      "index",
      "comparisonIndex",
      "attachmentId",
      "revisedPrompt",
      "seed",
      "settings",
      "error",
    ],
  },
  id: "id",
  sortable: ["createdAt", "costUsd"],
  default: { orderBy: [["createdAt", "desc"]], limit: 200 },
  maxLimit: 1000,
  count: true,
});

/**
 * The images in the trash, most recently trashed first — the gallery's Trash
 * tab. The same rows as `generatedImages` (it serves only the untrashed ones),
 * plus when each was trashed and its ledger entry (Restore / Delete
 * permanently address it).
 */
export const trashedImages = liveCollection("image-gen.trashed-images", {
  from: generatedImagesEntityRef,
  pick: [
    "state",
    "prompt",
    "model",
    "provider",
    "origin",
    "conversationId",
    "requestId",
    "comparisonId",
    "createdAt",
    "costUsd",
    "width",
    "height",
    "deletedAt",
  ],
  carry: {
    pick: [
      "id",
      "index",
      "comparisonIndex",
      "attachmentId",
      "revisedPrompt",
      "seed",
      "settings",
      "error",
      "trashEntryId",
    ],
  },
  id: "id",
  sortable: ["deletedAt", "createdAt"],
  default: { orderBy: [["deletedAt", "desc"]], limit: 200 },
  maxLimit: 1000,
  count: true,
});

/**
 * The requests (batches), as a window, newest first — a conversation's
 * history strip (`{ where: { conversationId }, orderBy: [["createdAt",
 * "asc"]] }`), a batch header, a request by id (`{ id }`), a comparison's
 * variants (`{ where: { comparisonId }, orderBy: [["comparisonIndex", "asc"]] }`).
 */
export const imageRequests = liveCollection("image-gen.requests", {
  from: imageRequestsEntityRef,
  pick: [
    "state",
    "prompt",
    "model",
    "provider",
    "origin",
    "conversationId",
    "comparisonId",
    "createdAt",
    "costUsd",
    "durationMs",
  ],
  carry: {
    pick: [
      "id",
      "comparisonIndex",
      "settings",
      "references",
      "error",
      "estimatedUsd",
      "startedAt",
      "finishedAt",
    ],
  },
  id: "id",
  sortable: ["createdAt", "costUsd", "durationMs", "comparisonIndex"],
  default: { orderBy: [["createdAt", "desc"]], limit: 100 },
  maxLimit: 500,
});

/** One image's attachment link (its bytes), as `attachments.by-owner` follows it. */
export const generatedImageAttachmentLinks = liveCollection(
  "image-gen.image-attachment-links",
  {
    from: generatedImageAttachmentLinksEntityRef,
    carry: { pick: ["ownerId", "attachmentId", "createdAt"] },
    baseExposures: false,
    id: compositeKey(["ownerId", "attachmentId"]),
    all: {
      by: ["ownerId"],
      orderBy: [["createdAt", "asc"]],
      max: ATTACHMENT_LINKS_MAX,
    },
  },
);

/** One request's reference-attachment links, as `attachments.by-owner` follows them. */
export const imageRequestAttachmentLinks = liveCollection(
  "image-gen.request-attachment-links",
  {
    from: imageRequestAttachmentLinksEntityRef,
    carry: { pick: ["ownerId", "attachmentId", "createdAt"] },
    baseExposures: false,
    id: compositeKey(["ownerId", "attachmentId"]),
    all: {
      by: ["ownerId"],
      orderBy: [["createdAt", "asc"]],
      max: ATTACHMENT_LINKS_MAX,
    },
  },
);

/** A calendar month, UTC: `YYYY-MM`. */
export const SpendMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "a month is YYYY-MM");

export const ImageGenSpendSchema = z.object({
  /** The month this is (`YYYY-MM`, UTC). */
  month: SpendMonthSchema,
  /**
   * What the month's requests cost: each settled one's reported cost (its
   * estimate when the cost is unknown — a provider that could not say, or a
   * request failed while its call ran), and each unsettled one's estimate —
   * the reservation the budget check holds.
   */
  spentUsd: z.number().nonnegative(),
  /** The monthly budget (`imageGenConfig.monthlyBudgetUsd`). */
  budgetUsd: z.number().nonnegative(),
});
export type ImageGenSpend = z.infer<typeof ImageGenSpendSchema>;

/**
 * The month a spend is read for, as a clock param: a UTC calendar month, the
 * same the budget check counts. The reader fills it (`useClockParam`) and
 * re-pins it at the turn of the UTC month.
 */
export const IMAGE_GEN_SPEND_MONTH = clockParam.month({ zone: "UTC" });

/**
 * A month's image spend against the budget — the prompt bar's tooltip:
 * `useLive(imageGenSpend, { month: useClockParam(IMAGE_GEN_SPEND_MONTH) })`.
 */
export const imageGenSpend = liveValue("image-gen.spend", {
  schema: ImageGenSpendSchema,
  params: { month: IMAGE_GEN_SPEND_MONTH },
});

/** The UTC calendar month `at` falls in, as `YYYY-MM`. */
export function spendMonthOf(at: Date): string {
  return at.toISOString().slice(0, 7);
}

/** The first instant of `month` (UTC) and of the month after it. */
export function spendMonthRange(month: string): { start: Date; end: Date } {
  const [y, m] = SpendMonthSchema.parse(month).split("-").map(Number) as [
    number,
    number,
  ];
  return {
    start: new Date(Date.UTC(y, m - 1, 1)),
    end: new Date(Date.UTC(y, m, 1)),
  };
}
