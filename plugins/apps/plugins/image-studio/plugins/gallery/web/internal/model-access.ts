import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  useCombinedResources,
  type ResourceResult,
  type ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { useAuthState } from "@plugins/auth/web";
import { useConfigResult } from "@plugins/config_v2/web";
import {
  imageModelCatalog,
  type ImageModel,
  type ImageModelCatalog,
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
   * `connected`: its account is connected. `not-connected`: its account is
   * not connected, or this build's auth does not know it.
   */
  access: "connected" | "not-connected";
}

/** What the Studio may generate with, once every read it needs answered. */
export interface ModelAccess {
  /** The whole catalog (a pair's colour is its place among every pair it lists). */
  catalog: ImageModelCatalog;
  /**
   * The catalog's providers that bill an account, in catalog order — the
   * model menu's groups. One that needs no account (the free test-pattern
   * provider, for tests and e2e) is never shown in the Studio.
   */
  providers: readonly ProviderAccess[];
  /** The models of the connected providers, in catalog order. */
  offered: readonly ImageModel[];
  /** Whether a real (account-backed) provider is connected. */
  anyConnected: boolean;
  /** The default model among `offered` (`imageGenConfig.preferredModels`), else the first offered. */
  defaultModel: ImageModel | null;
}

/**
 * Which image models the Studio may generate with, now: the catalog beside
 * auth's live state (a connect is never served by the catalog — auth owns
 * it) and the preferred default. One combined read: loading until all three
 * answer, a failure of any is the read's failure — never "nothing
 * connected".
 */
export function useModelAccess():
  ResourceResult<ModelAccess> | ResourceUnavailable {
  const reads = useCombinedResources({
    catalog: useLive(imageModelCatalog),
    auth: useAuthState(),
    config: useConfigResult(imageGenConfig),
  });
  return mapResource(reads, ({ catalog, auth, config }) => {
    const providers = catalog.providers.flatMap((entry): ProviderAccess[] => {
      const account = entry.authProviderId;
      if (account === null) return [];
      return [
        {
          entry,
          access:
            auth.providers[account]?.connected === true
              ? "connected"
              : "not-connected",
        },
      ];
    });
    const offered = providers
      .filter((p) => p.access === "connected")
      .flatMap((p) => p.entry.models);
    const preferred = resolvePreferredModel(config.preferredModels, offered);
    return {
      catalog,
      providers,
      offered,
      anyConnected: providers.some((p) => p.access === "connected"),
      defaultModel: preferred.ok ? preferred.model : (offered[0] ?? null),
    };
  });
}
