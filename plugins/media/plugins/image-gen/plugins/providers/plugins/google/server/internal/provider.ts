import { anySignal } from "@plugins/packages/plugins/floor-compat/core";
import { getTokenFromCentral } from "@plugins/auth/server";
import { GEMINI_PROVIDER_ID } from "@plugins/auth/plugins/gemini/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import { UnreachableError } from "@plugins/packages/plugins/unreachable/core";
import type {
  ImageProviderInput,
  ProviderRequest,
  ProviderResult,
  ProviderSlot,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { geminiService } from "./billing";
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

/** The real network: the Gemini API's own client, so the call is in its service's egress scope. */
const REAL: BatchDeps = {
  fetchImpl: (url, init) => geminiService.fetch(new Request(url, init)),
  deadlineMs: IMAGE_DEADLINE_MS,
};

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
      signal: anySignal([signal, deadline]),
    });
    text = await res.text();
  } catch (err) {
    // The caller's own abort is its decision, not Google's failure: rethrown.
    if (signal.aborted) throw err;
    // Google may have made (and billed) the image after the connection
    // went: what it cost is unknown.
    if (deadline.aborted) {
      return {
        ok: false,
        costUsd: null,
        error: {
          kind: "provider-failed",
          message: `Google made no image within ${deps.deadlineMs / 1000} s`,
          retryable: true,
        },
      };
    }
    // Google never reached (the client's UnreachableError), or the
    // connection failed once reached (fetch's own TypeError); anything else
    // is a bug here.
    if (!(err instanceof UnreachableError) && !(err instanceof TypeError))
      throw err;
    return {
      ok: false,
      costUsd: null,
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
      return { ok: false, error: { kind: "not-connected" }, costUsd: 0 };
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
 * aborting saves nothing. Each call is its own slot, so a safety block or a
 * rate limit partway through keeps the images the others made; a batch that
 * made none is the first failure in request order. Either way the cost is
 * every call's, failed ones included (`null` once any is unknown).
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
  let costUsd: number | null = 0;
  for (const outcome of outcomes) {
    costUsd =
      costUsd === null || outcome.costUsd === null
        ? null
        : costUsd + outcome.costUsd;
  }
  const firstFailure = outcomes.find((o) => !o.ok);
  if (firstFailure && !firstFailure.ok && outcomes.every((o) => !o.ok)) {
    return { ok: false, error: firstFailure.error, costUsd };
  }
  const slots: ProviderSlot[] = outcomes.map((o) =>
    o.ok ? { ok: true, image: o.image } : { ok: false, error: o.error },
  );
  return { ok: true, slots, costUsd };
}

export const googleImageProvider: ImageProviderInput = {
  id: "google",
  label: "Google · Gemini API",
  maker: "Google",
  authProviderId: GEMINI_PROVIDER_ID,
  models: GOOGLE_IMAGE_MODELS.map((m) => m.spec),
  generate,
};
