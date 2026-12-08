import { hash53 } from "@plugins/packages/plugins/string-hash/core";
import { mulberry32 } from "@plugins/packages/plugins/seeded-random/core";
import type {
  ImageModelSpec,
  Quality,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type {
  ImageProviderInput,
  ProviderError,
  ProviderImage,
  ProviderRequest,
  ProviderResult,
  ProviderSlot,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { encodePng } from "./png";

/** The fake provider's id: its model is `fake/test-pattern`. */
export const FAKE_PROVIDER_ID = "fake";

/** One free model making test patterns, sized like a real one's presets (smaller, so tests stay quick). */
export const FAKE_MODEL: ImageModelSpec = {
  key: "test-pattern",
  label: "Test pattern (not a real image)",
  family: "Test",
  description:
    "Free placeholder pictures (striped test patterns, never what the prompt describes) made on this machine — for trying the tool and the Studio without a provider account.",
  sizes: {
    square: { width: 512, height: 512 },
    landscape: { width: 768, height: 512 },
    portrait: { width: 512, height: 768 },
  },
  pricing: {
    kind: "by-quality",
    usdPerImage: {
      low: { square: 0, landscape: 0, portrait: 0 },
      medium: { square: 0, landscape: 0, portrait: 0 },
      high: { square: 0, landscape: 0, portrait: 0 },
    },
  },
  maxCount: 4,
  maxReferences: 4,
  transparency: true,
};

/**
 * A prompt holding `[fail:<kind>]` makes the fake fail the whole request with
 * that provider error (`not-connected`, `key-refused`, `out-of-credit`,
 * `content-rejected`, `invalid-request`, `provider-failed`); `[fail-last:<kind>]`
 * fails only the batch's last image (a partial batch). So every failure path
 * can be driven end to end.
 */
const FAIL_MARK = /\[fail:([a-z-]+)\]/;
const FAIL_LAST_MARK = /\[fail-last:([a-z-]+)\]/;

function failureOf(prompt: string, mark: RegExp): ProviderError | null {
  const kind = mark.exec(prompt)?.[1];
  if (kind === undefined) return null;
  switch (kind) {
    case "not-connected":
    case "key-refused":
    case "out-of-credit":
      return { kind };
    case "content-rejected":
    case "invalid-request":
      return { kind, message: `the fake provider was asked to fail (${kind})` };
    case "provider-failed":
      return {
        kind,
        message: "the fake provider was asked to fail",
        retryable: false,
      };
    default:
      return {
        kind: "invalid-request",
        message: `unknown fake failure "${kind}"`,
      };
  }
}

/** Stripe count per quality: the picture shows which quality it was made at. */
const BANDS: Record<Quality, number> = { low: 3, medium: 6, high: 12 };

/**
 * One picture: diagonal bands in two colours seeded by (prompt, index), a
 * transparent background when asked. Deterministic: the same request makes
 * the same bytes.
 */
async function picture(
  request: ProviderRequest,
  index: number,
): Promise<ProviderImage> {
  const { width, height } = request.model.sizes[request.settings.size];
  const seed = hash53(`${request.prompt}\u0000${index}`);
  const random = mulberry32(seed % 0x1_0000_0000);
  const a = [random(), random(), random()].map((v) => Math.round(v * 255));
  const b = [random(), random(), random()].map((v) => Math.round(v * 255));
  const bands = BANDS[request.settings.quality ?? "medium"];
  const period = (width + height) / bands;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const band = Math.floor((x + y) / period) % 2 === 0;
      const at = (y * width + x) * 4;
      const c = band ? a : b;
      rgba[at] = c[0] as number;
      rgba[at + 1] = c[1] as number;
      rgba[at + 2] = c[2] as number;
      rgba[at + 3] = request.settings.transparent && !band ? 0 : 255;
    }
  }
  return {
    bytes: await encodePng(width, height, rgba),
    mime: "image/png",
    width,
    height,
    revisedPrompt: null,
    seed,
    providerState: null,
  };
}

async function generate(
  request: ProviderRequest,
  signal: AbortSignal,
): Promise<ProviderResult> {
  signal.throwIfAborted();
  const failure = failureOf(request.prompt, FAIL_MARK);
  if (failure) return { ok: false, error: failure, costUsd: 0 };
  const failLast = failureOf(request.prompt, FAIL_LAST_MARK);
  const { count } = request.settings;
  const slots: ProviderSlot[] = [];
  for (let i = 0; i < count; i++) {
    slots.push(
      failLast !== null && i === count - 1
        ? { ok: false, error: failLast }
        : { ok: true, image: await picture(request, i) },
    );
  }
  return { ok: true, slots, costUsd: 0 };
}

/** The fake provider, as contributed: free, needs no account. */
export const fakeImageProvider: ImageProviderInput = {
  id: FAKE_PROVIDER_ID,
  label: "Test patterns",
  authProviderId: null,
  models: [FAKE_MODEL],
  generate,
};
