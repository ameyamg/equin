import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** LiteLLM's model price table, a file in its GitHub repository read raw once a day. */
export const litellmPricesService = defineExternalService({
  id: "litellm-prices",
  provider: "github",
  account: "public",
  hosts: ["raw.githubusercontent.com"],
  consoleUrl: "https://github.com/BerriAI/litellm",
  cost: {
    free: "A public repository file served by GitHub's raw host: anonymous, nothing billed.",
  },
  limits: {
    uncounted:
      "GitHub's raw host throttles heavy readers without publishing a figure; equin reads the one price file a day.",
  },
});
