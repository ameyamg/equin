import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** Des Mots et Des Arts' site: its paginated JSON listing of visits. */
export const dmdaService = defineExternalService({
  id: "dmda",
  provider: "dmda",
  account: "public",
  hosts: ["www.desmotsetdesarts.com"],
  consoleUrl: "https://www.desmotsetdesarts.com/",
  cost: {
    free: "The association's public website, read as its pages do: no account, nothing billed.",
  },
  limits: {
    none: "A public website that publishes no limit, read a few times a day.",
  },
});
