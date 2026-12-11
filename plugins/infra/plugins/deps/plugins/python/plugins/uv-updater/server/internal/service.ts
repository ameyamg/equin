import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** PyPI's JSON API: a release's upload time, read by the uv updater's cooldown. */
export const pypiService = defineExternalService({
  id: "pypi",
  provider: "pypi",
  account: "public",
  hosts: ["pypi.org"],
  consoleUrl: "https://pypi.org/",
  cost: {
    free: "Public package metadata: anonymous reads of PyPI cost nothing.",
  },
  limits: {
    uncounted:
      "PyPI rate-limits its JSON API without publishing a figure; the updater reads each package once a run.",
  },
});
