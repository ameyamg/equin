import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** The tweakcn theme registry: one theme's JSON fetched by id when the user imports it. */
export const tweakcnService = defineExternalService({
  id: "tweakcn",
  provider: "tweakcn",
  account: "public",
  hosts: ["tweakcn.com"],
  consoleUrl: "https://tweakcn.com/",
  billing: {
    free: "A public, keyless registry read: no account, nothing billed.",
  },
});
