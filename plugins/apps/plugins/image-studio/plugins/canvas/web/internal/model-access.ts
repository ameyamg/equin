import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  useCombinedResources,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { useAuthState } from "@plugins/auth/web";
import type { AuthStateValue } from "@plugins/auth/core";
import { useConfigResult } from "@plugins/config_v2/web";
import {
  imageModelCatalog,
  type ImageModel,
  type ImageModelCatalog,
  type ImageProviderEntry,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  createImageRequestEndpoint,
  imageGenConfig,
  resolvePreferredModel,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { useMachineAvailability } from "@plugins/infra/plugins/endpoints/web";
import type { MachineAvailability } from "@plugins/infra/plugins/endpoints/core";

/** One provider of the catalog, with whether the Studio can generate through it. */
export interface ProviderAccess {
  entry: ImageProviderEntry;
  /**
   * `connected`: its account is connected. `not-connected`: its account is
   * not connected, or this build's auth does not know it. `listed`: this
   * host cannot generate (`ModelAccess.generation` says why) and reads no
   * accounts — its models are listed to show what the Studio offers, and
   * nothing is sent.
   */
  access: "connected" | "not-connected" | "listed";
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
  /**
   * The models the prompt bar lists, in catalog order: the connected
   * providers' — every provider's where this host cannot generate.
   */
  offered: readonly ImageModel[];
  /** Whether a real (account-backed) provider is connected. */
  anyConnected: boolean;
  /** The default model among `offered` (`imageGenConfig.preferredModels`), else the first offered. */
  defaultModel: ImageModel | null;
  /**
   * Whether this host can send a generation at all: unavailable on a host
   * without the computer (the website's demo — the generate endpoint is
   * `needsMachine`), its message the sentence the prompt bar shows in its
   * disabled field, as the conversation composer does.
   */
  generation: MachineAvailability;
}

/**
 * Which image models the Studio may generate with, now: the catalog beside
 * auth's live state (a connect is never served by the catalog — auth owns
 * it) and the preferred default. One combined read: loading until all three
 * answer, a failure of any is the read's failure — never "nothing
 * connected". On a host that cannot generate (the website's demo) the
 * accounts are not read (they live on the computer): the catalog's models
 * are all `listed`, so the prompt bar still shows what it offers, disabled,
 * with `generation`'s sentence.
 */
export function useModelAccess(): ResourceResult<ModelAccess> {
  const generation = useMachineAvailability(createImageRequestEndpoint);
  const catalog = useLive(imageModelCatalog);
  const auth = useAuthState();
  const config = useConfigResult(imageGenConfig);
  const withAccounts = useCombinedResources({ catalog, auth, config });
  // Where nothing can be sent the accounts are not waited on: they are the
  // computer's, and the catalog alone says what would be offered.
  const withoutAccounts = useCombinedResources({ catalog, config });
  if (!generation.available)
    return mapResource(withoutAccounts, (d) =>
      accessOf(d.catalog, null, d.config.preferredModels, generation),
    );
  // No flaw: both reads are needsMachine on the same host, so one available
  // and the other not is a broken host, never a state to draw.
  if (withAccounts.status === "unavailable")
    throw new Error(
      `[image-studio] the generate endpoint is available here but the auth state is not: ${withAccounts.message}`,
    );
  return mapResource(withAccounts, (d) =>
    accessOf(d.catalog, d.auth, d.config.preferredModels, generation),
  );
}

/**
 * The access from its reads. `auth` `null`: the accounts are not read (the
 * host cannot generate) — every account-backed provider is `listed`.
 */
function accessOf(
  catalog: ImageModelCatalog,
  auth: AuthStateValue | null,
  preferredModels: Parameters<typeof resolvePreferredModel>[0],
  generation: MachineAvailability,
): ModelAccess {
  const providers = catalog.providers.flatMap((entry): ProviderAccess[] => {
    const account = entry.authProviderId;
    if (account === null) return [];
    return [
      {
        entry,
        access:
          auth === null
            ? "listed"
            : auth.providers[account]?.connected === true
              ? "connected"
              : "not-connected",
      },
    ];
  });
  const offered = providers
    .filter((p) => p.access !== "not-connected")
    .flatMap((p) => p.entry.models);
  const preferred = resolvePreferredModel(preferredModels, offered);
  return {
    catalog,
    providers,
    offered,
    anyConnected: providers.some((p) => p.access === "connected"),
    defaultModel: preferred.ok ? preferred.model : (offered[0] ?? null),
    generation,
  };
}

/** Whether the Studio can make an image now: `null`, or why not, in words. */
export type GenerationBlocked = string | null;

/**
 * Why a making action (Remix, Use as reference) cannot run now, or `null`:
 * the generation read still loading or failed, unavailable on this host, or
 * no image model connected. One reading, so every making action says the
 * same thing — the dock draws the same states in full.
 */
export function useGenerationBlocked(): GenerationBlocked {
  const read = useModelAccess();
  switch (read.status) {
    case "loading":
      return "Checking the image models…";
    case "error":
      return "The image models could not be read";
    case "ready":
      if (!read.data.generation.available) return read.data.generation.message;
      return read.data.anyConnected ? null : "Connect an image model first";
  }
}
