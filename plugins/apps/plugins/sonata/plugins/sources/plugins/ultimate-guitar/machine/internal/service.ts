import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** Ultimate Guitar's mobile API: a tab's content and the catalog search. */
export const ultimateGuitarService = defineExternalService({
  id: "ultimate-guitar",
  provider: "ultimate-guitar",
  account: "anonymous",
  hosts: ["api.ultimate-guitar.com"],
  consoleUrl: "https://www.ultimate-guitar.com/",
  cost: {
    free: "Read anonymously, as UG's own mobile app does: no account, no key, nothing billed.",
  },
  limits: {
    uncounted:
      "Ultimate Guitar throttles anonymous clients without publishing a figure; equin reads one tab per song a person opens.",
  },
});
