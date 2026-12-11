import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** crates.io's API: a crate's published versions and their times, read by the cargo updater. */
export const cratesIoService = defineExternalService({
  id: "crates-io",
  provider: "crates-io",
  account: "public",
  hosts: ["crates.io"],
  consoleUrl: "https://crates.io/",
  billing: {
    free: "Public crate metadata: anonymous reads of crates.io cost nothing (its crawler policy asks for one request a second and a User-Agent).",
  },
});
