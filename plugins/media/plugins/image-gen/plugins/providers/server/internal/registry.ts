import {
  assertRequestFits,
  type GenerationSettings,
  type ImageModel,
  type ImageModelId,
} from "../../core";
import {
  ImageGen,
  type ImageProvider,
  type ProviderError,
  type ProviderImage,
  type ProviderState,
  type ReferenceImage,
} from "./contribution";

/** Thrown for a model id no registered provider lists. */
export class UnknownImageModelError extends Error {
  constructor(readonly modelId: ImageModelId) {
    super(`no image provider lists the model "${modelId}"`);
    this.name = "UnknownImageModelError";
  }
}

/** Thrown when a provider breaks the contract (a bug in the provider, never a generation failure). */
export class ImageProviderContractError extends Error {
  constructor(provider: string, detail: string) {
    super(`image provider "${provider}" broke its contract: ${detail}`);
    this.name = "ImageProviderContractError";
  }
}

/** Every registered provider, in contribution order; their ids are unique (refused at registration). */
export function imageProviders(): readonly ImageProvider[] {
  return ImageGen.Provider.getContributions();
}

/** The model `id` and the provider that serves it. Throws {@link UnknownImageModelError}. */
export function resolveImageModel(
  id: ImageModelId,
  providers: readonly ImageProvider[] = imageProviders(),
): { provider: ImageProvider; model: ImageModel } {
  for (const provider of providers) {
    const model = provider.models.find((m) => m.id === id);
    if (model) return { provider, model };
  }
  throw new UnknownImageModelError(id);
}

/** One generation, as a consumer asks for it. */
export interface ImageGenerationRequest {
  model: ImageModelId;
  prompt: string;
  settings: GenerationSettings;
  references: readonly ReferenceImage[];
  /**
   * The stamped state of the image this one continues from (a generated
   * image's `providerState`), or `null` to start fresh. Handed to the provider
   * only when it made that state; for another provider's it is dropped — the
   * reference image carries the continuity across providers.
   */
  continueFrom: ProviderState | null;
}

/** A made image, its provider state stamped with the provider that made it. */
export type GeneratedImage = Omit<ProviderImage, "providerState"> & {
  providerState: ProviderState | null;
};

/** One image of {@link generateImages}' batch: made (its state stamped), or why not. */
export type GeneratedSlot =
  { ok: true; image: GeneratedImage } | { ok: false; error: ProviderError };

/** {@link generateImages}' outcome: a `ProviderResult` with stamped images. */
export type GenerationResult =
  | { ok: true; slots: readonly GeneratedSlot[]; costUsd: number | null }
  | { ok: false; error: ProviderError; costUsd: number | null };

/**
 * The one way to generate: resolves the model, refuses a request it cannot
 * take (`ImageRequestMisfitError`, before any call is paid for), calls its
 * provider once, and holds the provider to the contract — a batch answers
 * exactly `settings.count` slots, each made image of the preset's exact size
 * with its state stamped with its provider, and a billed cost that is a
 * finite non-negative number or `null`.
 */
export async function generateImages(
  request: ImageGenerationRequest,
  signal: AbortSignal,
  providers: readonly ImageProvider[] = imageProviders(),
): Promise<GenerationResult> {
  const { provider, model } = resolveImageModel(request.model, providers);
  assertRequestFits(model, {
    settings: request.settings,
    referenceCount: request.references.length,
  });
  const result = await provider.generate(
    {
      model,
      prompt: request.prompt,
      settings: request.settings,
      references: request.references,
      continueFrom:
        request.continueFrom?.provider === provider.id
          ? request.continueFrom.state
          : null,
    },
    signal,
  );
  if (
    result.costUsd !== null &&
    !(Number.isFinite(result.costUsd) && result.costUsd >= 0)
  ) {
    throw new ImageProviderContractError(
      provider.id,
      `answered a cost of ${result.costUsd} USD for ${model.id}`,
    );
  }
  if (!result.ok) return result;
  if (result.slots.length !== request.settings.count) {
    throw new ImageProviderContractError(
      provider.id,
      `asked for ${request.settings.count} images of ${model.id}, answered ${result.slots.length}`,
    );
  }
  const want = model.sizes[request.settings.size];
  for (const slot of result.slots) {
    if (!slot.ok) continue;
    const { image } = slot;
    if (image.width !== want.width || image.height !== want.height) {
      throw new ImageProviderContractError(
        provider.id,
        `asked for ${request.settings.size} (${want.width}×${want.height}) of ${model.id}, answered ${image.width}×${image.height}`,
      );
    }
  }
  return {
    ok: true,
    costUsd: result.costUsd,
    slots: result.slots.map((slot): GeneratedSlot => {
      if (!slot.ok) return slot;
      const { providerState, ...image } = slot.image;
      return {
        ok: true,
        image: {
          ...image,
          providerState:
            providerState === null || providerState === undefined
              ? null
              : { provider: provider.id, state: providerState },
        },
      };
    }),
  };
}
