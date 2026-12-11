import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** GitHub's REST API, read anonymously: each pinned download's newest releases. */
export const githubApiService = defineExternalService({
  id: "github-api",
  provider: "github",
  account: "public",
  hosts: ["api.github.com"],
  consoleUrl: "https://github.com/settings/billing",
  billing: {
    free: "Anonymous REST reads of public repositories' releases: rate-limited, never billed.",
  },
});
