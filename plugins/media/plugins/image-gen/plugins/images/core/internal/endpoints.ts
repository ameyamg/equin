import { z } from "zod";
import { TrashOutcomeSchema } from "@plugins/infra/plugins/trash/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import {
  GenerationSettingsSchema,
  ImageModelIdSchema,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { igcIdKind, igrIdKind, imgIdKind } from "./id-kinds";
import { ImageReferencesSchema } from "./entity";

/** The longest prompt a request takes (the tool's and the endpoint's bound). */
export const MAX_IMAGE_PROMPT_CHARS = 8000;

export const ImagePromptSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_IMAGE_PROMPT_CHARS);

/** The most images one request may make, whatever the model allows. */
export const MAX_IMAGES_PER_REQUEST = 8;

/** The most variants one send may compare — every (model, quality) pair a catalog offers is a handful. */
export const MAX_COMPARISON_VARIANTS = 8;

/**
 * One variant of a send: a model (omitted: the default,
 * `imageGenConfig.preferredModels`) and the settings it runs with.
 */
export const ImageVariantSchema = z.object({
  model: ImageModelIdSchema.optional(),
  settings: GenerationSettingsSchema,
});

/**
 * Generate without an agent turn (the Studio's prompt bar, Remix — D5): one
 * prompt over one or more variants, each a request of its own. Validates
 * every variant, reserves the whole send's estimate against the monthly
 * budget at once (all of it fits, or none is made), inserts the requests and
 * their pending images, answers their ids; the generations run in jobs and
 * the images fill in through `generatedImages`. Always `origin: "studio"`.
 * Several variants are one comparison (`comparisonId`, each request its
 * `comparisonIndex` in the order sent); one variant is a plain request
 * (`comparisonId: null`). Two variants naming the same model and quality are
 * refused, as is a variant whose settings do not fit its model
 * (`requestMisfits`, core of `providers`) — 400; 402 past the budget.
 *
 * Needs the computer: a generation calls a provider with an account, and
 * accounts live on the computer's central runtime — a host without it (the
 * website's demo) answers it unavailable, in these words, and the Studio
 * gates every making control on it.
 */
export const createImageRequestEndpoint = defineEndpoint({
  route: "POST /api/image-gen/requests",
  needsMachine: { feature: "Generating images" },
  body: z.object({
    prompt: ImagePromptSchema,
    variants: cappedList(ImageVariantSchema, {
      max: MAX_COMPARISON_VARIANTS,
    }).min(1),
    references: ImageReferencesSchema.optional(),
    conversationId: z.string().min(1).optional(),
  }),
  response: z.object({
    comparisonId: igcIdKind.schema.nullable(),
    /** One per variant, in the order sent. */
    requests: cappedList(
      z.object({
        requestId: igrIdKind.schema,
        imageIds: cappedList(imgIdKind.schema, {
          max: MAX_IMAGES_PER_REQUEST,
        }),
      }),
      { max: MAX_COMPARISON_VARIANTS },
    ),
  }),
});

/**
 * Give a request the conversation that now holds it (a Studio thread started
 * on it — D5). Refused 409 when it already belongs to another conversation.
 * Its images become that conversation's attachments.
 */
export const attachImageRequestEndpoint = defineEndpoint({
  route: "POST /api/image-gen/requests/:id/attach",
  body: z.object({ conversationId: z.string().min(1) }),
  response: z.object({}),
});

/**
 * Move one image to the trash (`infra/trash`): it leaves the gallery, and is
 * restored with `restoreTrash` or deleted for good with `purgeTrash` (or by the
 * 30-day sweep) — only then do its row and attachment link go. Answers the
 * ledger handle; `trashed: false` when the image is unknown or already
 * trashed. Refused 409 while its request is still running.
 */
export const trashGeneratedImageEndpoint = defineEndpoint({
  route: "DELETE /api/image-gen/images/:id",
  response: TrashOutcomeSchema,
});
