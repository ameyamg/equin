import type { ImageProviderInput } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { RUNWARE_PROVIDER_ID } from "@plugins/auth/plugins/runware/core";
import { RUNWARE_MODELS } from "./models";
import {
  GENERATE_BUDGET_MS,
  generateWithRunware,
  type GenerateDeps,
} from "./generate";
import { centralRunwareKey } from "./key";

const deps: GenerateDeps = {
  key: centralRunwareKey,
  fetch: (url, init) => fetch(url, init),
  budgetMs: GENERATE_BUDGET_MS,
  taskUUID: () => crypto.randomUUID(),
};

/** Runware as an image provider: the curated models, generating through one sync imageInference task. */
export const runwareImageProvider: ImageProviderInput = {
  id: "runware",
  label: "Runware",
  authProviderId: RUNWARE_PROVIDER_ID,
  models: RUNWARE_MODELS.map((m) => m.spec),
  generate: (request, signal) => generateWithRunware(request, signal, deps),
};
