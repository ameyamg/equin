import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import { ConfigV2, watchConfig } from "@plugins/config_v2/server";
import {
  attachImageRequestEndpoint,
  createImageRequestEndpoint,
  deleteGeneratedImageEndpoint,
  igrIdKind,
  imageGenConfig,
  imgIdKind,
} from "../core";
import {
  imageGenResourceContributions,
  imageGenSpendServed,
} from "./internal/resources";
import {
  handleAttachImageRequest,
  handleCreateImageRequest,
  handleDeleteGeneratedImage,
} from "./internal/endpoints";
import { imageGenExpireJob, imageGenRunJob } from "./internal/service";

export {
  ImageRequestRefusedError,
  REQUEST_DEADLINE_MS,
  RUN_TIMEOUT_MS,
  assertConversationExists,
  createImageRequest,
  requestModel,
  requestSettings,
  runImageRequest,
} from "./internal/service";
export type {
  CreatedImageRequest,
  MadeImage,
  NewImageRequest,
  RunOutcome,
  SettingsInput,
} from "./internal/service";
export { ImageBudgetExceededError, monthSpendUsd } from "./internal/store";
export {
  generatedImagesServed,
  imageGenSpendServed,
  imageRequestsServed,
} from "./internal/resources";
export { _imageGenImages, _imageGenRequests } from "./internal/tables";

export default {
  description:
    "Image records, portable half: the igr / img id kinds, the image_gen_requests and image_gen_images tables (bytes as linked attachments) served as image-gen.requests and image-gen.images (the gallery), the month's spend (image-gen.spend), the image-gen config (default model preference, monthly budget — $20), and the one generation path: createImageRequest (model, settings fit, references, budget reservation, origin rule, pending rows, expiry) and runImageRequest (claim, provider call, attachments, settle, conversation attachments). The Studio's endpoints: POST /api/image-gen/requests (run by the image-gen.run job), attach, delete.",
  contributions: [
    IdKinds.Kind({ kind: igrIdKind }),
    IdKinds.Kind({ kind: imgIdKind }),
    ConfigV2.Register({ descriptor: imageGenConfig }),
    ...imageGenResourceContributions,
  ],
  httpRoutes: {
    [createImageRequestEndpoint.route]: handleCreateImageRequest,
    [attachImageRequestEndpoint.route]: handleAttachImageRequest,
    [deleteGeneratedImageEndpoint.route]: handleDeleteGeneratedImage,
  },
  register: [imageGenRunJob, imageGenExpireJob],
  onReady: async () => {
    // The spend's budget is config: a change recomputes every month read.
    // Watched for the process's life.
    watchConfig(imageGenConfig, () => {
      imageGenSpendServed.notify();
    });
  },
} satisfies ServerPluginDefinition;
