import { serveValue } from "@plugins/network/plugins/live/server";
import { imageModelCatalog, type ImageModelCatalog } from "../../core";
import { imageProviders } from "./registry";
import type { ImageProvider } from "./contribution";

/** The catalog's answer for a set of providers: their data, never their `generate`. */
export function catalogOf(
  providers: readonly ImageProvider[],
): ImageModelCatalog {
  return {
    providers: providers.map((p) => ({
      id: p.id,
      label: p.label,
      maker: p.maker,
      authProviderId: p.authProviderId,
      models: [...p.models],
    })),
  };
}

export const imageModelCatalogServed = serveValue(imageModelCatalog, {
  source: "external",
  changes: {
    fixed: {
      reason:
        "providers and their curated models are contributions, registered at boot",
    },
  },
  loader: async () => catalogOf(imageProviders()),
});
