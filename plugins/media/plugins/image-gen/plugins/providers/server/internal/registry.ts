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

/** {@link generateImages}' outcome: a `ProviderResult` with stamped images. */
export type GenerationResult =
  | { ok: true; images: readonly GeneratedImage[]; costUsd: number | null }
  | { ok: false; error: ProviderError };

/**
 * The one way to generate: resolves the model, refuses a request it cannot
 * take (`ImageRequestMisfitError`, before any call is paid for), calls its
 * provider once, and holds the provider to the contract — a success carries
 * exactly `settings.count` images, each of the preset's exact size, each
 * one's state stamped with its provider.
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
  if (result.ok && result.images.length !== request.settings.count) {
    throw new ImageProviderContractError(
      provider.id,
      `asked for ${request.settings.count} images of ${model.id}, answered ${result.images.length}`,
    );
  }
  if (!result.ok) return result;
  const want = model.sizes[request.settings.size];
  for (const image of result.images) {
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
    images: result.images.map(({ providerState, ...image }) => ({
      ...image,
      providerState:
        providerState === null || providerState === undefined
          ? null
          : { provider: provider.id, state: providerState },
    })),
  };
}
