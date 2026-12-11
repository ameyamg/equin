import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** SalsaNueva's own courses API: the published term's dated occurrences. */
export const salsanuevaService = defineExternalService({
  id: "salsanueva",
  provider: "salsanueva",
  account: "public",
  hosts: ["salsanueva.fr"],
  consoleUrl: "https://salsanueva.fr/",
  cost: {
    free: "The school's public website API, read as its pages do: no account, nothing billed.",
  },
  limits: {
    none: "A public website API that publishes no limit, read a few times a day.",
  },
});
