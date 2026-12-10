import { z } from "zod";
import { wholeList } from "@plugins/packages/plugins/list-bound/core";

/**
 * The aspect ratios an image may be asked in — the prompt bar's Format pill
 * and the tool's `size`. Closed, in the order a picker lists them: square
 * first (every model's default), then tallest to widest. A model offers a
 * subset (its `sizes`), always square among them.
 */
export const ASPECT_RATIOS = [
  "1:1",
  "9:16",
  "2:3",
  "3:4",
  "4:5",
  "5:4",
  "4:3",
  "3:2",
  "16:9",
  "21:9",
] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

/** The ratio every model offers, and what a request gets when it names none. */
export const DEFAULT_ASPECT_RATIO: AspectRatio = "1:1";

/** An aspect ratio as width / height (`16:9` → 1.78). */
export function aspectValue(ratio: AspectRatio): number {
  const [w, h] = ratio.split(":");
  if (w === undefined || h === undefined) {
    throw new Error(`unreachable: aspect ratio "${ratio}" is not w:h`);
  }
  return Number(w) / Number(h);
}

/** The quality steps a model may offer, low to high. */
export const QUALITIES = ["low", "medium", "high"] as const;
export type Quality = (typeof QUALITIES)[number];

/**
 * A provider's id ("runware"): lowercase letters, digits and dashes, so it can
 * prefix a model id with `/` unambiguously.
 */
export const ImageProviderIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, "an image provider id is [a-z][a-z0-9-]*")
  .brand<"ImageProviderId">();
export type ImageProviderId = z.output<typeof ImageProviderIdSchema>;

/**
 * A model's global id: `<provider>/<the model's key at the provider>`, e.g.
 * `runware/google:gemini-nano-banana@3`. Never written by hand: the registry
 * derives it from the provider's id and the model's `key`
 * ({@link imageModelId}), and a string from outside (a tool argument, a config
 * value) becomes one through {@link parseImageModelId}.
 */
export const ImageModelIdSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]*\/\S+$/,
    "an image model id is <provider>/<model key>",
  )
  .brand<"ImageModelId">();
export type ImageModelId = z.output<typeof ImageModelIdSchema>;

/** The model id of `key` at `provider`. */
export function imageModelId(
  provider: ImageProviderId,
  key: string,
): ImageModelId {
  return ImageModelIdSchema.parse(`${provider}/${key}`);
}

/** Thrown for a string that is not spelled `<provider>/<model key>`. */
export class InvalidImageModelIdError extends Error {
  constructor(readonly value: string) {
    super(
      `"${value}" is not an image model id: expected <provider>/<model key>, e.g. "runware/google:gemini-nano-banana@3"`,
    );
    this.name = "InvalidImageModelIdError";
  }
}

/** Reads an outside string as a model id (whether the model exists is the registry's question). */
export function parseImageModelId(value: string): ImageModelId {
  const parsed = ImageModelIdSchema.safeParse(value);
  if (!parsed.success) throw new InvalidImageModelIdError(value);
  return parsed.data;
}

const PixelsSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type Pixels = z.infer<typeof PixelsSchema>;

const UsdSchema = z.number().nonnegative();

/**
 * What one image costs, in USD, whatever its aspect ratio (every model makes
 * each ratio at about the same pixel count, so at one price). The pricing's shape IS the model's
 * quality knob: a `flat` model has none, a `by-quality` model offers exactly
 * the qualities it prices — so a model cannot offer a quality it has no price
 * for, or price one it does not offer.
 *
 * An estimate only: what a request really cost is the provider's own figure
 * (`ProviderResult.costUsd`), so a stale price moves the estimate, never the
 * books.
 */
export const ImagePricingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flat"), usdPerImage: UsdSchema }),
  z.object({
    kind: z.literal("by-quality"),
    usdPerImage: z
      .object({
        low: UsdSchema.optional(),
        medium: UsdSchema.optional(),
        high: UsdSchema.optional(),
      })
      .refine(
        (byQuality) => QUALITIES.some((q) => byQuality[q] !== undefined),
        "a by-quality price names at least one quality",
      ),
  }),
]);
export type ImagePricing = z.infer<typeof ImagePricingSchema>;

/**
 * A model as its provider declares it: everything but its global id, which
 * the registry derives from the provider ({@link imageModelId}).
 */
export const ImageModelSpecSchema = z.object({
  /** The model's id at its provider (Runware: its AIR, `google:gemini-nano-banana@3`). */
  key: z.string().min(1).regex(/^\S+$/, "a model key has no whitespace"),
  /** "Nano Banana 3". */
  label: z.string().min(1),
  /** "Google" — the picker groups by it. */
  family: z.string().min(1),
  /**
   * The model at a glance, where its name does not fit (a gallery tile's
   * caption): an emoji for its line (🍌 for every Nano Banana) and the short
   * word that tells it from its siblings ("3", "Pro", "2.6"). Two models of
   * one label (one model sold by two accounts) share it.
   */
  mark: z.object({
    emoji: z.string().min(1).max(8),
    short: z.string().min(1).max(6),
  }),
  /** One line for the picker. */
  description: z.string(),
  /**
   * The aspect ratios the model offers, each with the exact pixels it makes
   * for it; square always among them.
   */
  sizes: z
    .partialRecord(z.enum(ASPECT_RATIOS), PixelsSchema)
    .refine(
      (sizes) => sizes[DEFAULT_ASPECT_RATIO] !== undefined,
      `a model offers ${DEFAULT_ASPECT_RATIO}`,
    ),
  pricing: ImagePricingSchema,
  /** The most images one request may ask for. */
  maxCount: z.number().int().min(1),
  /** The most reference images one request may pass; 0 = text-to-image only. */
  maxReferences: z.number().int().min(0),
  /** Whether it can make a transparent background. */
  transparency: z.boolean(),
});
export type ImageModelSpec = z.infer<typeof ImageModelSpecSchema>;

/** A model with its global id and provider — what the catalog lists and a request names. */
export const ImageModelSchema = ImageModelSpecSchema.extend({
  id: ImageModelIdSchema,
  provider: ImageProviderIdSchema,
});
export type ImageModel = z.output<typeof ImageModelSchema>;

/** Every model a provider lists, declared once — a curated handful, not a search result. */
export const ImageModelsSchema = wholeList(ImageModelSchema, {
  reason: "one provider's curated models — a handful",
});

/** The qualities a model offers, low to high; empty when it has no quality knob. */
export function modelQualities(model: ImageModelSpec): readonly Quality[] {
  const { pricing } = model;
  if (pricing.kind === "flat") return [];
  return QUALITIES.filter((q) => pricing.usdPerImage[q] !== undefined);
}

/** The aspect ratios `model` offers, in {@link ASPECT_RATIOS} order. */
export function modelAspectRatios(
  model: ImageModelSpec,
): readonly AspectRatio[] {
  return ASPECT_RATIOS.filter((r) => model.sizes[r] !== undefined);
}

/**
 * The pixels `model` makes at `ratio`. Throws for a ratio it does not offer:
 * a request reaching a provider has passed the fit check
 * (`requestMisfits`), so a miss here is a caller bug.
 */
export function modelPixels(model: ImageModelSpec, ratio: AspectRatio): Pixels {
  const pixels = model.sizes[ratio];
  if (pixels === undefined) {
    throw new Error(
      `${model.label} does not offer aspect ratio ${ratio} (${modelAspectRatios(model).join(", ")})`,
    );
  }
  return pixels;
}
