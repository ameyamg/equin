import {
  assertRequestFits,
  modelPixels,
  type GenerationSettings,
  type ImageModel,
  type ImageModelId,
} from "../../core";
import {
  ImageGen,
  type ImageProvider,
  type ProviderError,
  type ProviderHandoff,
  type ProviderImage,
  type ProviderResult,
  type ProviderState,
  type ProviderTicket,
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
 * The provider handed the request off: it is still running, and is asked
 * about again with `ticket` ({@link collectImages}) after `checkAfterMs`.
 */
export type GenerationHandoff = ProviderHandoff;

/** The longest wait a handoff may ask for before its next check. */
export const MAX_CHECK_AFTER_MS = 60_000;

/**
 * The one way to generate: resolves the model, refuses a request it cannot
 * take (`ImageRequestMisfitError`, before any call is paid for), calls its
 * provider once, and holds the provider to the contract — a batch answers
 * exactly `settings.count` slots, each made image of the preset's exact size
 * with its state stamped with its provider, and a billed cost that is a
 * finite non-negative number or `null`; a handoff (the request runs on, to be
 * {@link collectImages collected}) carries a JSON ticket and a delay in
 * `[0, MAX_CHECK_AFTER_MS]`.
 */
export async function generateImages(
  request: ImageGenerationRequest,
  signal: AbortSignal,
  providers: readonly ImageProvider[] = imageProviders(),
): Promise<GenerationResult | GenerationHandoff> {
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
  return checkAnswer(provider, model, request.settings, result);
}

/** A handed-off request, asked about again. */
export interface ImageCollectRequest {
  model: ImageModelId;
  settings: GenerationSettings;
  ticket: ProviderTicket;
}

/**
 * Asks a handed-off request's provider about it once: its result (held to
 * the same contract as {@link generateImages}'), or another handoff. A
 * provider that cannot collect (it never hands off) broke the contract.
 */
export async function collectImages(
  request: ImageCollectRequest,
  signal: AbortSignal,
  providers: readonly ImageProvider[] = imageProviders(),
): Promise<GenerationResult | GenerationHandoff> {
  const { provider, model } = resolveImageModel(request.model, providers);
  if (provider.collect === null) {
    throw new ImageProviderContractError(
      provider.id,
      `was asked to collect a handed-off request of ${model.id}, but never hands one off`,
    );
  }
  const result = await provider.collect(
    { model, settings: request.settings, ticket: request.ticket },
    signal,
  );
  return checkAnswer(provider, model, request.settings, result);
}

/** A ticket is flat JSON: what survives the request row, unchanged. */
function isFlatJson(ticket: unknown): ticket is ProviderTicket {
  if (typeof ticket !== "object" || ticket === null || Array.isArray(ticket))
    return false;
  return Object.values(ticket).every(
    (v) =>
      v === null ||
      typeof v === "string" ||
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v)),
  );
}

function checkAnswer(
  provider: ImageProvider,
  model: ImageModel,
  settings: GenerationSettings,
  result: ProviderResult | ProviderHandoff,
): GenerationResult | GenerationHandoff {
  if (result.ok === "handoff") {
    if (!isFlatJson(result.ticket)) {
      throw new ImageProviderContractError(
        provider.id,
        `handed off ${model.id} with a ticket that is not flat JSON: ${JSON.stringify(result.ticket)}`,
      );
    }
    if (!(
      Number.isFinite(result.checkAfterMs) &&
      result.checkAfterMs >= 0 &&
      result.checkAfterMs <= MAX_CHECK_AFTER_MS
    )) {
      throw new ImageProviderContractError(
        provider.id,
        `handed off ${model.id} asking to check again after ${result.checkAfterMs} ms (0–${MAX_CHECK_AFTER_MS})`,
      );
    }
    return result;
  }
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
  if (result.slots.length !== settings.count) {
    throw new ImageProviderContractError(
      provider.id,
      `asked for ${settings.count} images of ${model.id}, answered ${result.slots.length}`,
    );
  }
  const want = modelPixels(model, settings.size);
  for (const slot of result.slots) {
    if (!slot.ok) continue;
    const { image } = slot;
    if (image.width !== want.width || image.height !== want.height) {
      throw new ImageProviderContractError(
        provider.id,
        `asked for ${settings.size} (${want.width}×${want.height}) of ${model.id}, answered ${image.width}×${image.height}`,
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
