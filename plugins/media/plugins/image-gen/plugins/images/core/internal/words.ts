import type { ImageModel } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import type { ImageRequestError } from "./entity";

/** Where a person changes the default model and the budget. */
const SETTINGS_PLACE = "Settings → Config → Image generation";

/** The default model, or why there is none. */
export type PreferredModel =
  { ok: true; model: ImageModel } | { ok: false; message: string };

/**
 * The first of `preferred` (the config's ordered model ids) that `models`
 * (every catalog model) lists. None listed is an answer in words, naming the
 * catalog's models — never a silent pick of another provider's.
 */
export function resolvePreferredModel(
  preferred: readonly string[],
  models: readonly ImageModel[],
): PreferredModel {
  for (const id of preferred) {
    const model = models.find((m) => m.id === id);
    if (model) return { ok: true, model };
  }
  const listed =
    models.length === 0
      ? "no image model is installed"
      : `the catalog lists: ${models.map((m) => m.id).join(", ")}`;
  return {
    ok: false,
    message: `none of the preferred default models (${preferred.join(", ") || "none set"}) is in the image model catalog — ${listed}. Name a model, or set the preference in ${SETTINGS_PLACE}.`,
  };
}

/**
 * The preferred ids the catalog does not list — a stale or mistyped id, or a
 * provider not installed here. Not an error (providers are optional): the
 * health report shows them, so a stale id is seen rather than skipped
 * silently.
 */
export function preferredModelMisses(
  preferred: readonly string[],
  models: readonly ImageModel[],
): string[] {
  const listed = new Set<string>(models.map((m) => m.id));
  return preferred.filter((id) => !listed.has(id));
}

/** A failed request's error, in words its user can act on. */
export function describeRequestError(
  error: ImageRequestError,
  provider: string,
): string {
  switch (error.kind) {
    case "not-connected":
      return `${provider} is not connected — the user adds its key in Settings → Accounts.`;
    case "key-refused":
      return `${provider} refused the stored key — the user replaces it in Settings → Accounts.`;
    case "out-of-credit":
      return `The ${provider} account is out of credit — the user tops it up at the provider.`;
    case "content-rejected":
      return `${provider}'s content filter refused the request: ${error.message}`;
    case "invalid-request":
      return `${provider} refused the request as invalid: ${error.message}`;
    case "provider-failed":
      return `${provider} failed: ${error.message}${error.retryable ? " (asking again may work)" : ""}`;
    case "interrupted":
      return "The generation was interrupted (the server running it stopped) and never finished.";
    case "internal":
      return `The generation failed on our side: ${error.message}`;
  }
}

export { SETTINGS_PLACE };
