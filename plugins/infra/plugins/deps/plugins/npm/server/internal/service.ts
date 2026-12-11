import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** The npm registry: each package's published versions and release times, read by the npm updater. */
export const npmRegistryService = defineExternalService({
  id: "npm-registry",
  provider: "npm",
  account: "public",
  hosts: ["registry.npmjs.org"],
  consoleUrl: "https://www.npmjs.com/",
  cost: {
    free: "Public package metadata: anonymous reads of the npm registry cost nothing.",
  },
  limits: {
    uncounted:
      "The npm registry rate-limits anonymous reads without publishing a figure; the dependency check reads each package once a run.",
  },
});
