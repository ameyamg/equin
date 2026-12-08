import { getTokenFromCentral } from "@plugins/auth/server";
import { GEMINI_PROVIDER_ID } from "@plugins/auth/plugins/gemini/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import type {
  ImageProviderInput,
  ProviderImage,
  ProviderRequest,
  ProviderResult,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { GOOGLE_IMAGE_MODELS, ratesOf } from "./models";
import {
  INTERACTIONS_URL,
  interactionBody,
  previousInteractionIdOf,
  readInteraction,
  type InteractionOutcome,
} from "./interactions";

/**
 * How long one image may take. A bound around a third-party API, not a fix:
 * a 1K image answers in seconds to tens of seconds; Google asks clients to
 * allow up to 300 s for its heaviest (4K / 8K, high thinking) outputs, and a
 * 1K one past 180 s is stuck.
 */
const IMAGE_DEADLINE_MS = 180_000;

/** What a batch is made with — the real network and deadline, unless a test says otherwise. */
export interface BatchDeps {
  /** The one call shape this provider makes — `fetch`'s, narrowed so a test fake needs no cast. */
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  deadlineMs: number;
}

const REAL: BatchDeps = { fetchImpl: fetch, deadlineMs: IMAGE_DEADLINE_MS };

/** One image's interaction: the POST, bounded, read. */
async function oneImage(
  apiKey: string,
  request: ProviderRequest,
  previousInteractionId: string | null,
  signal: AbortSignal,
  deps: BatchDeps,
): Promise<InteractionOutcome> {
  const deadline = awakeTimeoutSignal(deps.deadlineMs);
  let res: Response;
  let text: string;
  try {
    res = await deps.fetchImpl(INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(interactionBody(request, previousInteractionId)),
      signal: AbortSignal.any([signal, deadline]),
    });
    text = await res.text();
  } catch (err) {
    // The caller's own abort is its decision, not Google's failure: rethrown.
    if (signal.aborted) throw err;
    if (deadline.aborted) {
      return {
        ok: false,
        error: {
          kind: "provider-failed",
          message: `Google made no image within ${deps.deadlineMs / 1000} s`,
          retryable: true,
        },
      };
    }
    // fetch rejects with a TypeError when the network fails; anything else
    // is a bug here.
    if (!(err instanceof TypeError)) throw err;
    return {
      ok: false,
      error: {
        kind: "provider-failed",
        message: `Could not reach Google's Gemini API: ${err.message}`,
        retryable: true,
      },
    };
  }
  return readInteraction(res.status, text, {
    key: request.model.key,
    rates: ratesOf(request.model.key),
  });
}

/** Every image of a request: the key read from auth central, then the batch. */
async function generate(
  request: ProviderRequest,
  signal: AbortSignal,
): Promise<ProviderResult> {
  const token = await getTokenFromCentral({ providerId: GEMINI_PROVIDER_ID });
  if (!token.ok) {
    if (token.needsConsent) {
      return { ok: false, error: { kind: "not-connected" } };
    }
    throw new Error(
      `Gemini API key unavailable from auth central: ${token.message}`,
    );
  }
  return generateBatch(token.accessToken, request, signal);
}

/**
 * A request's images: one interaction per image (Google makes one image per
 * interaction), all at once, each continuing the same earlier interaction
 * when there is one. Every call is let to settle: cutting a sibling's
 * connection would not stop Google making (and billing) its image, so
 * aborting saves nothing. The first failure, in request order, is the answer
 * — a partial batch is a failure, per the contract (whose failure arm carries
 * no cost: the images the batch did pay for go unrecorded).
 */
export async function generateBatch(
  apiKey: string,
  request: ProviderRequest,
  signal: AbortSignal,
  deps: BatchDeps = REAL,
): Promise<ProviderResult> {
  const previous = previousInteractionIdOf(
    request.continueFrom,
    request.model.key,
  );
  const outcomes = await Promise.all(
    Array.from({ length: request.settings.count }, () =>
      oneImage(apiKey, request, previous, signal, deps),
    ),
  );
  const images: ProviderImage[] = [];
  let costUsd: number | null = 0;
  for (const outcome of outcomes) {
    if (!outcome.ok) return { ok: false, error: outcome.error };
    images.push(outcome.image);
    costUsd =
      costUsd === null || outcome.costUsd === null
        ? null
        : costUsd + outcome.costUsd;
  }
  return { ok: true, images, costUsd };
}

export const googleImageProvider: ImageProviderInput = {
  id: "google",
  label: "Google (Gemini API)",
  authProviderId: GEMINI_PROVIDER_ID,
  models: GOOGLE_IMAGE_MODELS.map((m) => m.spec),
  generate,
};
