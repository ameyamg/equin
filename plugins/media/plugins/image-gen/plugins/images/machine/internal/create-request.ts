import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { createImageRequestEndpoint } from "../../core";
import {
  ImageBudgetExceededError,
  ImageRequestRefusedError,
  createImageRequests,
} from "../../server";
import { imageGenRunJob } from "./run-job";

/**
 * The Studio's direct generation (D5): rows now, the images through the run
 * jobs. The computer's half: a generation needs an account, which lives on
 * the computer's central runtime.
 */
export const handleCreateImageRequest = implementMachine(
  createImageRequestEndpoint,
  async ({ body }) => {
    let created;
    try {
      created = await createImageRequests(
        {
          prompt: body.prompt,
          variants: body.variants.map((v) => ({
            model: v.model ?? null,
            settings: v.settings,
          })),
          references: body.references ?? [],
          caller: {
            kind: "studio",
            conversationId: body.conversationId ?? null,
          },
        },
        imageGenRunJob,
      );
    } catch (err) {
      if (err instanceof ImageRequestRefusedError) {
        throw new HttpError(400, err.message);
      }
      if (err instanceof ImageBudgetExceededError) {
        throw new HttpError(402, err.message);
      }
      throw err;
    }
    return {
      comparisonId: created.comparisonId,
      requests: created.requests.map((r) => ({
        requestId: r.requestId,
        imageIds: r.imageIds,
      })),
    };
  },
);
