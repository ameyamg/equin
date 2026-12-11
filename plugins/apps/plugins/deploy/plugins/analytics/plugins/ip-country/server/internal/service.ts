import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** DB-IP's IP-to-Country Lite download: the monthly CSV the weekly refresh fetches. */
export const dbIpService = defineExternalService({
  id: "db-ip",
  provider: "db-ip",
  account: "public",
  hosts: ["download.db-ip.com"],
  consoleUrl: "https://db-ip.com/db/download/ip-to-country-lite",
  cost: {
    free: "The Lite database is a free monthly download under CC BY 4.0: no account, no key.",
  },
  limits: {
    none: "One download a month of a public file: no quota applies.",
  },
});
