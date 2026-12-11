import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** The Openverse API: open-licence image search for the wallpaper picker. */
export const openverseService = defineExternalService({
  id: "openverse",
  provider: "openverse",
  account: "anonymous",
  hosts: ["api.openverse.org"],
  consoleUrl: "https://api.openverse.org/v1/",
  cost: {
    free: "Openverse is a free public API (WordPress.org's): read anonymously, rate-limited, never billed.",
  },
  limits: {
    uncounted:
      "Openverse rate-limits anonymous reads (a burst and a daily cap it does not commit to in figures); equin reads one search per wallpaper refresh, so no meter counts them.",
  },
});
