import { modelPixels } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type { ProviderRequest } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { runwareModel } from "./models";

/** A reference image as the data URI Runware's `inputs.referenceImages` takes. */
function dataUri(ref: { bytes: Uint8Array; mime: string }): string {
  return `data:${ref.mime};base64,${Buffer.from(ref.bytes).toString("base64")}`;
}

/**
 * The request body for one generation: a single `imageInference` task
 * (https://runware.ai/docs/models-api/model-schemas), answered in the same
 * HTTP response (`deliveryMethod` sync, the default) as base64 with its cost.
 * Transparent output is PNG (an alpha channel; Runware refuses JPG for it),
 * opaque output WEBP (smaller in the JSON answer).
 */
export function buildInferenceTask(
  request: ProviderRequest,
  taskUUID: string,
): unknown[] {
  const { model, settings, references } = request;
  const entry = runwareModel(model.key);
  const { width, height } = modelPixels(model, settings.size);
  const taskSettings = entry.settings(settings);
  return [
    {
      taskType: "imageInference",
      taskUUID,
      model: model.key,
      positivePrompt: request.prompt,
      width,
      height,
      numberResults: settings.count,
      outputType: "base64Data",
      outputFormat: settings.transparent ? "PNG" : "WEBP",
      includeCost: true,
      ...(references.length > 0
        ? { inputs: { referenceImages: references.map(dataUri) } }
        : {}),
      ...(taskSettings ? { settings: taskSettings } : {}),
    },
  ];
}
