import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import {
  ImageModelSpecSchema,
  ImageProviderEntrySchema,
  imageModelId,
  type GenerationSettings,
  type ImageModel,
  type ImageModelSpec,
  type ImageProviderId,
} from "../../core";

/** A reference image, as bytes the caller already resolved — a provider never reads equin storage. */
export interface ReferenceImage {
  bytes: Uint8Array;
  mime: string;
}

/** One generation, as the provider receives it: the model resolved, the settings already known to fit it. */
export interface ProviderRequest {
  model: ImageModel;
  prompt: string;
  settings: GenerationSettings;
  /** In the order the caller gave them; at most `model.maxReferences`. */
  references: readonly ReferenceImage[];
  /**
   * The opaque `providerState` an earlier image of THIS provider handed back,
   * for a provider that keeps a multi-turn chain on its side; `null` to start
   * fresh. Never another provider's: `generateImages` matches the state's
   * stamped provider before handing it on. A provider with no such chain
   * ignores it.
   */
  continueFrom: unknown;
}

/**
 * A provider's opaque multi-turn state, stamped with the provider that made
 * it — what a caller keeps beside an image and passes back to continue from it.
 */
export interface ProviderState {
  provider: ImageProviderId;
  state: unknown;
}

/** One made image. */
export interface ProviderImage {
  bytes: Uint8Array;
  mime: string;
  /**
   * The image's pixels: exactly the model's for the aspect ratio (`model.sizes[settings.size]`) —
   * `generateImages` refuses any other size as a contract breach, so a
   * model's `sizes` must be what it really makes.
   */
  width: number;
  height: number;
  /** The prompt the model actually used, when it rewrote the one it was given. */
  revisedPrompt: string | null;
  /**
   * The seed the provider reports, as its JSON number: a seed above 2^53 is
   * not kept exactly, so it may not replay.
   */
  seed: number | null;
  /** Opaque state a later request passes back as `continueFrom`; `null` when the provider keeps none. */
  providerState: unknown;
}

/**
 * Why a generation failed, discriminated so the caller tells its user (an
 * agent, a person) something actionable — never a bare message to parse.
 */
export type ProviderError =
  /** The provider's account is not connected (no key). */
  | { kind: "not-connected" }
  /** The provider refused the stored key. */
  | { kind: "key-refused" }
  /** The account has no credit left. */
  | { kind: "out-of-credit" }
  /** The provider's content filter refused the prompt or a reference. */
  | { kind: "content-rejected"; message: string }
  /** The provider refused the request's shape (a bug on our side, or a model change). */
  | { kind: "invalid-request"; message: string }
  /** Anything else: the provider failed, and says whether asking again may help. */
  | { kind: "provider-failed"; message: string; retryable: boolean };

/** One image of a batch: made, or why that one was not. */
export type ProviderSlot =
  { ok: true; image: ProviderImage } | { ok: false; error: ProviderError };

/**
 * A generation's outcome. A failure is a value, not a throw, because the
 * caller records it (the request row's error) and words it for its user.
 *
 * - `ok: true` — the batch ran image by image: exactly `settings.count`
 *   slots, in request order, each made or failed on its own (a safety block
 *   or a rate limit partway through fails only the images it hit; the made
 *   ones are kept, since they were paid for).
 * - `ok: false` — the request failed as a whole, no image made (not
 *   connected, key refused, out of credit, the whole request refused).
 *
 * Both carry `costUsd`: what the provider billed for the whole call, made
 * and failed images alike — `0` when it billed nothing, `null` when it
 * cannot say (the caller then counts its estimate). So every attempt's spend
 * reaches the books.
 */
export type ProviderResult =
  | {
      ok: true;
      slots: readonly ProviderSlot[];
      costUsd: number | null;
    }
  | { ok: false; error: ProviderError; costUsd: number | null };

/**
 * A provider's ticket for a request it handed off: what it needs to ask about
 * the request again (Runware: its task UUID). Flat JSON, because the caller
 * stores it on the request row and hands it back after a restart.
 */
export type ProviderTicket = Readonly<
  Record<string, string | number | boolean | null>
>;

/**
 * The provider is still making the images and cannot be waited on: the
 * caller asks again with `ticket` (`collect`) after `checkAfterMs`. Only a
 * provider with no change signal answers this (Runware past its 120 s sync
 * window) — what it billed is known once the request is collected.
 */
export interface ProviderHandoff {
  ok: "handoff";
  ticket: ProviderTicket;
  /** How long to wait before the next `collect`, in ms (≥ 0). */
  checkAfterMs: number;
}

/** What a `collect` is handed: the ticket and what the request asked for. */
export interface CollectRequest {
  model: ImageModel;
  settings: GenerationSettings;
  ticket: ProviderTicket;
}

interface ProviderCommon {
  /** [a-z][a-z0-9-]* — the prefix of every model id it lists. */
  id: string;
  /** The billing account's name, as people read it: "Runware", "Google · Gemini API". */
  label: string;
  /** Who makes the models it sells when that is one maker ("Google"); `null` for a marketplace. */
  maker: string | null;
  /** The `Auth.Provider` id of the account it calls with; `null` for none. */
  authProviderId: string | null;
  /** Its curated models; each one's id is derived as `<id>/<key>`. */
  models: readonly ImageModelSpec[];
}

/**
 * What a provider plugin contributes: a provider that always answers within
 * its call, or one that may hand a request off — and then must say how to
 * collect it. A `generate` that may answer a {@link ProviderHandoff} without
 * a `collect` does not type-check.
 */
export type ImageProviderInput = ProviderCommon &
  (
    | {
        /**
         * Makes one request's images: one bounded call to the provider (its
         * own deadline — a third-party API), no retry. Throws only for a bug;
         * every failure the provider answers is a {@link ProviderError}.
         */
        generate(
          request: ProviderRequest,
          signal: AbortSignal,
        ): Promise<ProviderResult>;
        collect?: never;
      }
    | {
        /** As above, or a handoff: the request runs on, to be collected. */
        generate(
          request: ProviderRequest,
          signal: AbortSignal,
        ): Promise<ProviderResult | ProviderHandoff>;
        /**
         * Asks once about a handed-off request: its result, or another
         * handoff (still running). One bounded call, no retry.
         */
        collect(
          request: CollectRequest,
          signal: AbortSignal,
        ): Promise<ProviderResult | ProviderHandoff>;
      }
  );

/** A provider as registered: its id branded and each model's id derived. */
export interface ImageProvider {
  id: ImageProviderId;
  label: string;
  maker: string | null;
  authProviderId: string | null;
  models: readonly ImageModel[];
  generate(
    request: ProviderRequest,
    signal: AbortSignal,
  ): Promise<ProviderResult | ProviderHandoff>;
  /** `null` for a provider that never hands a request off. */
  collect:
    | ((
        request: CollectRequest,
        signal: AbortSignal,
      ) => Promise<ProviderResult | ProviderHandoff>)
    | null;
}

/** Validates a contribution at registration, so a malformed one fails the boot that loads it. */
export function registerProvider(input: ImageProviderInput): ImageProvider {
  const { id, label, maker, authProviderId } = ImageProviderEntrySchema.pick({
    id: true,
    label: true,
    maker: true,
    authProviderId: true,
  }).parse(input);
  const keys = new Set<string>();
  const models = input.models.map((raw): ImageModel => {
    const spec = ImageModelSpecSchema.parse(raw);
    if (keys.has(spec.key)) {
      throw new Error(`image provider "${id}" lists model "${spec.key}" twice`);
    }
    keys.add(spec.key);
    return { ...spec, id: imageModelId(id, spec.key), provider: id };
  });
  if (models.length === 0) {
    throw new Error(`image provider "${id}" lists no models`);
  }
  const { collect } = input;
  return {
    id,
    label,
    maker,
    authProviderId,
    models,
    generate: (request, signal) => input.generate(request, signal),
    collect:
      collect === undefined
        ? null
        : (request, signal) => collect(request, signal),
  };
}

/**
 * The open set of image providers. A provider plugin contributes
 * `ImageGen.Provider({ … })` from its `server/`; consumers read the set only
 * through `imageProviders()`, `resolveImageModel()` and `generateImages()` —
 * never naming a provider.
 */
/**
 * A registration that refuses a provider id it has already registered — so
 * two providers sharing an id fail the boot that loads the second, before any
 * read. One per contribution kind; a test makes its own.
 */
export function createProviderRegistration(): (
  input: ImageProviderInput,
) => ImageProvider {
  const registered = new Set<string>();
  return (input) => {
    const provider = registerProvider(input);
    if (registered.has(provider.id)) {
      throw new Error(`two image providers are registered as "${provider.id}"`);
    }
    registered.add(provider.id);
    return provider;
  };
}

/**
 * The provider list by its own name: what a supervised job's `run` body
 * hands `read` (`image-gen.run`), which the build resolves by import name.
 */
export const ImageProviderList = defineServerContribution<
  ImageProvider,
  ImageProviderInput
>("image-gen.provider", {
  project: createProviderRegistration(),
  docLabel: (p) => p.id,
});

export const ImageGen = {
  Provider: ImageProviderList,
};
