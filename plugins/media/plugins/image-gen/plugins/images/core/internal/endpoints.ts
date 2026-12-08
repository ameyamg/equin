import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import {
  GenerationSettingsSchema,
  ImageModelIdSchema,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { igrIdKind, imgIdKind } from "./id-kinds";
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

/**
 * Generate without an agent turn (the Studio's prompt bar, Remix — D5):
 * validates, checks the budget, inserts the request and its pending images,
 * answers their ids at once; the generation runs in a job and the images fill
 * in through `generatedImages`. Always `origin: "studio"`. `model` omitted:
 * the default (`imageGenConfig.preferredModels`). `settings` must fit the
 * model (`requestMisfits`, core of `providers`) — refused 400 otherwise, and
 * 402 past the monthly budget.
 */
export const createImageRequestEndpoint = defineEndpoint({
  route: "POST /api/image-gen/requests",
  body: z.object({
    prompt: ImagePromptSchema,
    model: ImageModelIdSchema.optional(),
    settings: GenerationSettingsSchema,
    references: ImageReferencesSchema.optional(),
    conversationId: z.string().min(1).optional(),
  }),
  response: z.object({
    requestId: igrIdKind.schema,
    imageIds: cappedList(imgIdKind.schema, { max: MAX_IMAGES_PER_REQUEST }),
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
 * Delete one image: its row and its attachment link go, so the orphan sweep
 * reclaims the bytes unless something else (a conversation) still links them.
 * Refused 409 while its request is still running.
 */
export const deleteGeneratedImageEndpoint = defineEndpoint({
  route: "DELETE /api/image-gen/images/:id",
  response: z.object({}),
});
