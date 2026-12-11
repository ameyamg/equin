import type { ImageProviderInput } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { RUNWARE_PROVIDER_ID } from "@plugins/auth/plugins/runware/core";
import { RUNWARE_MODELS } from "./models";
import {
  GENERATE_BUDGET_MS,
  generateWithRunware,
  type GenerateDeps,
} from "./generate";
import { centralRunwareKey } from "./key";
import { runwareFetch } from "./billing";
import { COLLECT_BUDGET_MS, collectFromRunware } from "./collect";

const deps: GenerateDeps = {
  key: centralRunwareKey,
  // Through Runware's client, so the egress audit sees every call as its own.
  fetch: runwareFetch,
  budgetMs: GENERATE_BUDGET_MS,
  taskUUID: () => crypto.randomUUID(),
  // Ticket stamps judged against Runware's own lag (`taskNotFound` grace).
  now: () => wallNow("external"),
};

/**
 * Runware as an image provider: the curated models, generating through one
 * sync imageInference task, handed off when it outlives Runware's 120 s
 * window and collected by its UUID (`getResponse`).
 */
export const runwareImageProvider: ImageProviderInput = {
  id: "runware",
  label: "Runware",
  maker: null,
  authProviderId: RUNWARE_PROVIDER_ID,
  models: RUNWARE_MODELS.map((m) => m.spec),
  generate: (request, signal) => generateWithRunware(request, signal, deps),
  collect: (request, signal) =>
    collectFromRunware(request, signal, {
      key: deps.key,
      fetch: deps.fetch,
      now: deps.now,
      budgetMs: COLLECT_BUDGET_MS,
    }),
};
