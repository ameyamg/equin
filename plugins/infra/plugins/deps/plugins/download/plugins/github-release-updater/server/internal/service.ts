import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/** GitHub's REST API, read anonymously: each pinned download's newest releases. */
export const githubApiService = defineExternalService({
  id: "github-api",
  provider: "github",
  account: "public",
  hosts: ["api.github.com"],
  consoleUrl: "https://github.com/settings/billing",
  cost: {
    free: "Anonymous REST reads of public repositories' releases: rate-limited, never billed.",
  },
  limits: {
    uncounted:
      "GitHub allows 60 anonymous REST requests an hour per IP address (403 'API rate limit exceeded' past it); the updater reads each tool's latest release once a run, so no meter counts them.",
  },
});
