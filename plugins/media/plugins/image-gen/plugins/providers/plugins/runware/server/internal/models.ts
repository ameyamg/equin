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
 * Every model, the same three presets: 1:1 1024×1024, 3:2 1248×832 and 2:3
 * 832×1248 — a pair each model's schema lists as exact (Nano Banana 3 and
 * FLUX 3 take a closed `oneOf` of width×height pairs, both "1K (3:2)" /
 * "1K (2:3)"; GPT Image takes any multiple of 16 from 0.66 to 8.29 MP, ratio
 * 1:3–3:1, and these are). Runware's answer carries no size, so the provider
 * reads each image's real pixels from its bytes, and `generateImages` refuses
 * any other size.
 */
const SIZES: ImageModelSpec["sizes"] = {
  square: { width: 1024, height: 1024 },
  landscape: { width: 1248, height: 832 },
  portrait: { width: 832, height: 1248 },
};

/**
 * At most 4 per request, below Runware's 20: the whole batch comes back as
 * base64 in ONE JSON answer, and the tool's count is 1–4.
 */
const MAX_COUNT = 4;

const flat = (usd: number): ImageModelSpec["pricing"] => ({
  kind: "flat",
  usdPerImage: { square: usd, landscape: usd, portrait: usd },
});

/** Opaque unless asked: `auto` lets the model pick a transparent background on its own. */
const background = (s: GenerationSettings) =>
  s.transparent ? "transparent" : "opaque";

/**
 * GPT Image 2.6 is billed by token (Runware: $30 per 1M image-output tokens),
 * with no per-quality price published. The estimate takes OpenAI's published
 * image-output token counts for a ~1 MP gpt-image image — low 272, medium
 * 1056, high 4160 — at that rate; all three presets are ~1.04 MP. An estimate
 * only: the recorded cost is Runware's own `cost`. Read 2026-12-08.
 */
const gptImageUsd = (outputTokens: number) => {
  const usd = (outputTokens * 30) / 1_000_000;
  return { square: usd, landscape: usd, portrait: usd };
};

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
      sizes: SIZES,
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
      sizes: SIZES,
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
      sizes: SIZES,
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
