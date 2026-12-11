import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** The Openverse API: open-licence image search for the wallpaper picker. */
export const openverseService = defineExternalService({
  id: "openverse",
  provider: "openverse",
  account: "anonymous",
  hosts: ["api.openverse.org"],
  consoleUrl: "https://api.openverse.org/v1/",
  billing: {
    free: "Openverse is a free public API (WordPress.org's): read anonymously, rate-limited, never billed.",
  },
});
