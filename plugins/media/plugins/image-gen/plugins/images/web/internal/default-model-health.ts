import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { useConfigResult } from "@plugins/config_v2/web";
import type { HealthStatus } from "@plugins/shell/plugins/health-report/web";
import {
  imageModelCatalog,
  type ImageModelCatalog,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  imageGenConfig,
  preferredModelMisses,
  resolvePreferredModel,
} from "../../core";

/**
 * The "Image models" row: whether the default model preference
 * (`imageGenConfig.preferredModels`) names models the catalog lists. Absent
 * when every preferred id is installed; info (not a fault — a provider is
 * optional) when some are not, naming them and the model in use, so a stale
 * or mistyped id is seen rather than skipped; info too when none is — a
 * request must then name its model, which is worth knowing and nothing to
 * fix until the user installs a provider (attention would sit on every
 * install that has none, with nothing to act on).
 */
export function defaultModelHealth(
  preferred: ResourceResult<{ preferredModels: string[] }>,
  catalog: ResourceResult<ImageModelCatalog>,
): HealthStatus {
  if (preferred.status === "loading" || catalog.status === "loading") {
    return { state: "unknown" };
  }
  if (preferred.status === "error") {
    return { state: "unknown", summary: "Couldn't read the image settings" };
  }
  if (catalog.status === "error") {
    return {
      state: "unknown",
      summary: "Couldn't read the image model catalog",
    };
  }
  const ids = preferred.data.preferredModels;
  const models = catalog.data.providers.flatMap((p) => [...p.models]);
  const chosen = resolvePreferredModel(ids, models);
  if (!chosen.ok) {
    return {
      state: "info",
      title: "No default image model",
      summary: `None of the preferred default models (${ids.join(", ") || "none set"}) is installed, so every image request must name its model. Set the preference in Settings → Config → Image generation.`,
    };
  }
  const misses = preferredModelMisses(ids, models);
  if (misses.length === 0) return { state: "absent" };
  return {
    state: "info",
    title: "Image models",
    summary: `Default model: ${chosen.model.label} (${chosen.model.id}). Not installed here: ${misses.join(", ")} — a provider that is not installed, or a stale id in Settings → Config → Image generation.`,
  };
}

/** The row's `useStatus`. */
export function useDefaultModelHealth(): HealthStatus {
  return defaultModelHealth(
    useConfigResult(imageGenConfig),
    useLive(imageModelCatalog),
  );
}
