import type {
  GenerationSettings,
  ImageModelSpec,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";

/**
 * One curated Runware model: its spec (the catalog's data) and the
 * `settings` object its imageInference task takes — each model's schema
 * declares its own and refuses anything else (`additionalProperties: false`).
 */
export interface RunwareModel {
  spec: ImageModelSpec;
  /** The task's `settings`, or `undefined` for a model that takes none we set. */
  settings(s: GenerationSettings): Record<string, string> | undefined;
}

/**
 * Each model's 1K pixels per aspect ratio — pairs its schema lists as exact
 * (read 2026-12-10 at https://runware.ai/docs/models/<slug>/schema.json).
 * Runware's answer carries no size, so the provider reads each image's real
 * pixels from its bytes, and `generateImages` refuses any other size.
 *
 * Nano Banana 3: Google's own area-based table (hence 895 and 1493).
 */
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

/** FLUX 3: its closed `oneOf` of "1K (<ratio>)" pairs (some marked `~`: near the ratio). */
const FLUX_3_SIZES: ImageModelSpec["sizes"] = {
  "1:1": { width: 1024, height: 1024 },
  "9:16": { width: 768, height: 1360 },
  "2:3": { width: 832, height: 1248 },
  "3:4": { width: 880, height: 1184 },
  "4:5": { width: 912, height: 1152 },
  "5:4": { width: 1152, height: 912 },
  "4:3": { width: 1184, height: 880 },
  "3:2": { width: 1248, height: 832 },
  "16:9": { width: 1360, height: 768 },
  "21:9": { width: 1568, height: 672 },
};

/**
 * GPT Image takes any multiple of 16 per side, 0.66–8.29 MP, ratio 1:3–3:1:
 * each ratio at ~1 MP, exact where multiples of 16 allow (16:9 is 1360×768,
 * as FLUX's).
 */
const GPT_IMAGE_SIZES: ImageModelSpec["sizes"] = {
  "1:1": { width: 1024, height: 1024 },
  "9:16": { width: 768, height: 1360 },
  "2:3": { width: 832, height: 1248 },
  "3:4": { width: 864, height: 1152 },
  "4:5": { width: 896, height: 1120 },
  "5:4": { width: 1120, height: 896 },
  "4:3": { width: 1152, height: 864 },
  "3:2": { width: 1248, height: 832 },
  "16:9": { width: 1360, height: 768 },
  "21:9": { width: 1568, height: 672 },
};

/**
 * At most 4 per request, below Runware's 20: the whole batch comes back as
 * base64 in ONE JSON answer, and the tool's count is 1–4.
 */
const MAX_COUNT = 4;

const flat = (usd: number): ImageModelSpec["pricing"] => ({
  kind: "flat",
  usdPerImage: usd,
});

/** Opaque unless asked: `auto` lets the model pick a transparent background on its own. */
const background = (s: GenerationSettings) =>
  s.transparent ? "transparent" : "opaque";

/**
 * GPT Image 2.6 is billed by token (Runware: $30 per 1M image-output tokens),
 * with no per-quality price published. The estimate takes OpenAI's published
 * image-output token counts for a ~1 MP gpt-image image — low 272, medium
 * 1056, high 4160 — at that rate; every ratio is ~1 MP. An estimate only:
 * the recorded cost is Runware's own `cost`. Read 2026-12-08.
 */
const gptImageUsd = (outputTokens: number) => (outputTokens * 30) / 1_000_000;

/**
 * The launch list (D3), each entry checked on 2026-12-08 against the model's
 * schema at https://runware.ai/docs/models/<slug>/schema.json (AIR id, sizes,
 * `numberResults`, `inputs.referenceImages.maxItems`, `settings`, price).
 * None of the three takes a request `seed`, so none is sent.
 */
export const RUNWARE_MODELS: readonly RunwareModel[] = [
  {
    // google-gemini-nano-banana-3: $0.0336 per 1K image (+ $0.00168 per input image).
    spec: {
      key: "google:gemini-nano-banana@3",
      label: "Nano Banana 3",
      family: "Google",
      mark: { emoji: "🍌", short: "3" },
      description:
        "Fast and cheap, good at following edits across turns; transparent backgrounds.",
      sizes: NANO_BANANA_3_SIZES,
      pricing: flat(0.0336),
      maxCount: MAX_COUNT,
      maxReferences: 14,
      transparency: true,
    },
    settings: (s) => ({ background: background(s) }),
  },
  {
    // openai-gpt-image-2-6-sunburst: token-billed (see gptImageUsd).
    spec: {
      key: "openai:gpt-image@2.6-sunburst",
      label: "GPT Image 2.6",
      family: "OpenAI",
      mark: { emoji: "🖌️", short: "2.6" },
      description:
        "The quality pick: precise text and layout; quality low to high; transparent backgrounds.",
      sizes: GPT_IMAGE_SIZES,
      pricing: {
        kind: "by-quality",
        usdPerImage: {
          low: gptImageUsd(272),
          medium: gptImageUsd(1056),
          high: gptImageUsd(4160),
        },
      },
      maxCount: MAX_COUNT,
      maxReferences: 16,
      transparency: true,
    },
    settings: (s) => {
      if (s.quality === null) {
        throw new Error(
          "unreachable: GPT Image prices qualities, so a fitting request names one",
        );
      }
      return { quality: s.quality, background: background(s) };
    },
  },
  {
    // bfl-flux-3-image: $0.048 per 1K image; no background setting.
    spec: {
      key: "bfl:flux@3-image",
      label: "FLUX 3",
      family: "Black Forest Labs",
      mark: { emoji: "⚡", short: "3" },
      description:
        "Photographic detail and multi-reference control; no transparency.",
      sizes: FLUX_3_SIZES,
      pricing: flat(0.048),
      maxCount: MAX_COUNT,
      maxReferences: 10,
      transparency: false,
    },
    settings: () => undefined,
  },
];

/** The Runware entry for a model key; throws for a key this provider does not list. */
export function runwareModel(key: string): RunwareModel {
  const model = RUNWARE_MODELS.find((m) => m.spec.key === key);
  if (!model) throw new Error(`Runware lists no model "${key}"`);
  return model;
}
