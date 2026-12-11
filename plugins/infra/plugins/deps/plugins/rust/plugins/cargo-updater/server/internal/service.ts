import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** crates.io's API: a crate's published versions and their times, read by the cargo updater. */
export const cratesIoService = defineExternalService({
  id: "crates-io",
  provider: "crates-io",
  account: "public",
  hosts: ["crates.io"],
  consoleUrl: "https://crates.io/",
  cost: {
    free: "Public crate metadata: anonymous reads of crates.io cost nothing (its crawler policy asks for one request a second and a User-Agent).",
  },
  limits: {
    uncounted:
      "crates.io's crawler policy asks for at most one request a second; the updater reads each crate once a run, so no meter counts them.",
  },
});
