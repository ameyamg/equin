import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  useCombinedResources,
  type ResourceResult,
  type ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { useAuthState } from "@plugins/auth/web";
import { useAudience } from "@plugins/audience/web";
import { useConfigResult } from "@plugins/config_v2/web";
import {
  imageModelCatalog,
  type ImageModel,
  type ImageProviderEntry,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  imageGenConfig,
  resolvePreferredModel,
} from "@plugins/media/plugins/image-gen/plugins/images/core";

/** One provider of the catalog, with whether the Studio can generate through it. */
export interface ProviderAccess {
  entry: ImageProviderEntry;
  /**
   * `connected`: its account is connected. `test`: it needs no account (the
   * fake provider) — offered to a developer only. `not-connected`: its
   * account is not connected, or this build's auth does not know it.
   */
  access: "connected" | "test" | "not-connected";
}

/** What the Studio may generate with, once every read it needs answered. */
export interface ModelAccess {
  providers: readonly ProviderAccess[];
  /** Whether the user is a developer (the test model is offered). */
  developer: boolean;
  /** The models the prompt bar offers, in catalog order. */
  offered: readonly ImageModel[];
  /** Whether a real (account-backed) provider is connected. */
  anyConnected: boolean;
  /** The default model among `offered` (`imageGenConfig.preferredModels`), else the first offered. */
  defaultModel: ImageModel | null;
}

/**
 * Which image models the Studio may generate with, now: the catalog beside
 * auth's live state (a connect is never served by the catalog — auth owns
 * it), the audience (the test model is a developer's) and the preferred
 * default. One combined read: loading until all four answer, a failure of
 * any is the read's failure — never "nothing connected".
 */
export function useModelAccess():
  ResourceResult<ModelAccess> | ResourceUnavailable {
  const reads = useCombinedResources({
    catalog: useLive(imageModelCatalog),
    auth: useAuthState(),
    audience: useAudience(),
    config: useConfigResult(imageGenConfig),
  });
  return mapResource(reads, ({ catalog, auth, audience, config }) => {
    const developer = audience === "developer";
    const providers = catalog.providers.map((entry): ProviderAccess => ({
      entry,
      access:
        entry.authProviderId === null
          ? "test"
          : auth.providers[entry.authProviderId]?.connected === true
            ? "connected"
            : "not-connected",
    }));
    const offered = providers
      .filter(
        (p) => p.access === "connected" || (p.access === "test" && developer),
      )
      .flatMap((p) => p.entry.models);
    const preferred = resolvePreferredModel(config.preferredModels, offered);
    return {
      providers,
      developer,
      offered,
      anyConnected: providers.some((p) => p.access === "connected"),
      defaultModel: preferred.ok ? preferred.model : (offered[0] ?? null),
    };
  });
}
