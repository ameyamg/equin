import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** CoworkMeet's own Supabase project: the public listing of its free coworking sessions and their photos. */
export const coworkmeetService = defineExternalService({
  id: "coworkmeet",
  provider: "coworkmeet",
  account: "public",
  hosts: ["zouzqrendnialuqtmorh.supabase.co", "www.coworkmeet.fr"],
  consoleUrl: "https://www.coworkmeet.fr/",
  billing: {
    free: "Read with the site's own public (anon) key, as its pages do: the association's project, nothing billed to equin.",
  },
});
