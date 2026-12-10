import type { ImageModelSpec } from "@plugins/media/plugins/image-gen/plugins/providers/core";

/**
 * What one model's tokens cost, USD per 1M tokens, on the Gemini API's
 * standard paid tier — what a generation's `usage` is billed at
 * ({@link costOfUsage}). Image output is the image itself; text output and
 * thinking share one rate.
 */
export interface TokenRates {
  input: number;
  imageOutput: number;
  textAndThinkingOutput: number;
}

/** A model as this provider lists it: its spec, and the rates its usage is billed at. */
export interface GoogleImageModel {
  spec: ImageModelSpec;
  rates: TokenRates;
}

/** Nano Banana 3's 1K pixels per aspect ratio (Google's table: area-based, hence 895 and 1493). */
const NANO_BANANA_3_SIZES: ImageModelSpec["sizes"] = {
  "1:1": { width: 1024, height: 1024 },
  "9:16": { width: 756, height: 1344 },
  "2:3": { width: 832, height: 1248 },
  "3:4": { width: 864, height: 1152 },
  "4:5": { width: 895, height: 1120 },
  "5:4": { width: 1120, height: 895 },
  "4:3": { width: 1152, height: 864 },
  "3:2": { width: 1248, height: 832 },
  "16:9": { width: 1344, height: 756 },
  "21:9": { width: 1493, height: 640 },
};

/**
 * The curated Gemini image models (Google's "Nano Banana" family), read from
 * Google's pages on 2026-12-08:
 * - sizes: aistudio.google.com/docs/image-generation, the 1K column of each
 *   model's aspect-ratio table, every ratio of ASPECT_RATIOS (re-read
 *   2026-12-10). Requests ask for `1K`.
 * - prices: aistudio.google.com/docs/pricing and each model's page. The
 *   per-image price is the 1K image's output tokens (Nano Banana 3: 1,120 at
 *   $30/1M = $0.0336; Pro: 1,120 at $120/1M = $0.134). The input prompt and
 *   the thinking the model always does add a little; what a request really
 *   cost is computed from its usage ({@link costOfUsage}), so the estimate
 *   runs slightly under the books, never over.
 * - references: up to 14 per request on both (the image-generation page).
 *
 * Every image comes back exactly the preset's pixels or `generateImages`
 * refuses it as a contract breach — so a size Google changes fails loudly.
 */
export const GOOGLE_IMAGE_MODELS: readonly GoogleImageModel[] = [
  {
    spec: {
      key: "gemini-nano-banana-3",
      label: "Nano Banana 3",
      family: "Google",
      mark: { emoji: "🍌", short: "3" },
      description:
        "Google's latest image model: fast, cheap, strong at edits and multi-turn refinement. Billed to your Gemini API key (Google AI plan credits apply).",
      sizes: NANO_BANANA_3_SIZES,
      pricing: { kind: "flat", usdPerImage: 0.0336 },
      maxCount: 4,
      maxReferences: 14,
      transparency: true,
    },
    rates: { input: 1.5, imageOutput: 30, textAndThinkingOutput: 7.5 },
  },
  {
    spec: {
      key: "gemini-3-pro-image",
      label: "Nano Banana Pro",
      family: "Google",
      mark: { emoji: "🍌", short: "Pro" },
      description:
        "Google's premium image model: best text rendering and fidelity, about 4× Nano Banana 3's price. Billed to your Gemini API key.",
      sizes: {
        "1:1": { width: 1024, height: 1024 },
        "9:16": { width: 768, height: 1376 },
        "2:3": { width: 848, height: 1264 },
        "3:4": { width: 896, height: 1200 },
        "4:5": { width: 928, height: 1152 },
        "5:4": { width: 1152, height: 928 },
        "4:3": { width: 1200, height: 896 },
        "3:2": { width: 1264, height: 848 },
        "16:9": { width: 1376, height: 768 },
        "21:9": { width: 1584, height: 672 },
      },
      pricing: { kind: "flat", usdPerImage: 0.134 },
      maxCount: 4,
      maxReferences: 14,
      transparency: false,
    },
    rates: { input: 2, imageOutput: 120, textAndThinkingOutput: 12 },
  },
];

/** The rates of the model listed under `key`; throws for a key this provider does not list (a registry bug). */
export function ratesOf(key: string): TokenRates {
  const model = GOOGLE_IMAGE_MODELS.find((m) => m.spec.key === key);
  if (!model)
    throw new Error(`the Google image provider lists no model "${key}"`);
  return model.rates;
}
