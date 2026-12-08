import { z } from "zod";
import {
  QUALITIES,
  SIZE_PRESETS,
  modelQualities,
  type ImageModelSpec,
  type Quality,
} from "./model";

/** The knobs one request sets — the prompt bar's pills, the tool's arguments. */
export const GenerationSettingsSchema = z.object({
  size: z.enum(SIZE_PRESETS),
  /** `null` exactly when the model has no quality knob (its pricing is `flat`). */
  quality: z.enum(QUALITIES).nullable(),
  /** Images in the batch, 1..`model.maxCount`. */
  count: z.number().int().min(1),
  transparent: z.boolean(),
});
export type GenerationSettings = z.infer<typeof GenerationSettingsSchema>;

/** What one request asks of a model, beyond its prompt. */
export interface RequestShape {
  settings: GenerationSettings;
  /** How many reference images it passes (0..`model.maxReferences`). */
  referenceCount: number;
}

/**
 * The settings a request gets for what its caller left unset: square, one
 * image, opaque, and the model's middle quality — `medium` when offered, else
 * its lowest.
 */
export function defaultSettings(model: ImageModelSpec): GenerationSettings {
  const qualities = modelQualities(model);
  const quality: Quality | null = qualities.includes("medium")
    ? "medium"
    : (qualities[0] ?? null);
  return { size: "square", quality, count: 1, transparent: false };
}

/** A request the model cannot take, each reason in words. */
export class ImageRequestMisfitError extends Error {
  constructor(
    readonly model: string,
    readonly reasons: readonly string[],
  ) {
    super(`${model} cannot take this request: ${reasons.join("; ")}`);
    this.name = "ImageRequestMisfitError";
  }
}

/** Every way `request` exceeds what `model` offers; empty when it fits. */
export function requestMisfits(
  model: ImageModelSpec,
  request: RequestShape,
): string[] {
  const { settings, referenceCount } = request;
  const reasons: string[] = [];
  const qualities = modelQualities(model);
  if (qualities.length === 0 && settings.quality !== null) {
    reasons.push(`it has no quality setting (got "${settings.quality}")`);
  }
  if (qualities.length > 0 && settings.quality === null) {
    reasons.push(`a quality is required: ${qualities.join(", ")}`);
  }
  if (settings.quality !== null && qualities.length > 0) {
    if (!qualities.includes(settings.quality)) {
      reasons.push(
        `quality "${settings.quality}" is not offered (${qualities.join(", ")})`,
      );
    }
  }
  if (!Number.isInteger(settings.count) || settings.count < 1) {
    reasons.push(
      `count must be a whole number of at least 1 (got ${settings.count})`,
    );
  } else if (settings.count > model.maxCount) {
    reasons.push(
      `at most ${model.maxCount} images per request (got ${settings.count})`,
    );
  }
  if (settings.transparent && !model.transparency) {
    reasons.push("it cannot make a transparent background");
  }
  if (referenceCount > model.maxReferences) {
    reasons.push(
      model.maxReferences === 0
        ? "it takes no reference images"
        : `at most ${model.maxReferences} reference images (got ${referenceCount})`,
    );
  }
  return reasons;
}

/** Throws {@link ImageRequestMisfitError} unless `model` can take `request`. */
export function assertRequestFits(
  model: ImageModelSpec,
  request: RequestShape,
): void {
  const reasons = requestMisfits(model, request);
  if (reasons.length > 0)
    throw new ImageRequestMisfitError(model.label, reasons);
}

/** A request's estimate: its USD cost, or why the model cannot take it. */
export type CostEstimate =
  { ok: true; usd: number } | { ok: false; reasons: readonly string[] };

/**
 * The estimated USD cost of a request — the one estimate the prompt bar shows
 * and a budget check reserves. Pure data over the model's pricing, so the web
 * and the server agree. A result, not a throw: a render reads it while the
 * settings may not fit the model yet (a model just switched), and an
 * impossible request has no number.
 *
 * Reference images are not priced: the books are the provider's own figure
 * (`ProviderResult.costUsd`), so a model that bills its inputs is
 * under-estimated by them, never mis-recorded.
 */
export function estimateCostUsd(
  model: ImageModelSpec,
  settings: GenerationSettings,
): CostEstimate {
  const reasons = requestMisfits(model, { settings, referenceCount: 0 });
  if (reasons.length > 0) return { ok: false, reasons };
  const { pricing } = model;
  const bySize =
    pricing.kind === "flat"
      ? pricing.usdPerImage
      : settings.quality === null
        ? undefined
        : pricing.usdPerImage[settings.quality];
  if (bySize === undefined) {
    throw new Error(
      `unreachable: ${model.label} fits quality "${settings.quality}" but has no price for it`,
    );
  }
  return { ok: true, usd: bySize[settings.size] * settings.count };
}

/**
 * `settings` carried onto `model` (a model switch in a picker): the size kept,
 * the quality kept when offered (else the model's default), the count clamped
 * to `maxCount`, transparency dropped when the model has none. Always fits.
 */
export function fitSettings(
  model: ImageModelSpec,
  settings: GenerationSettings,
): GenerationSettings {
  const qualities = modelQualities(model);
  const quality =
    settings.quality !== null && qualities.includes(settings.quality)
      ? settings.quality
      : defaultSettings(model).quality;
  const count = Math.min(
    Math.max(1, Math.floor(settings.count)),
    model.maxCount,
  );
  return {
    size: settings.size,
    quality,
    count,
    transparent: settings.transparent && model.transparency,
  };
}
