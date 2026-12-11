import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * Notion's public API, reached by central's OAuth flow (authorize, token,
 * the signed-in user) with the user's Notion connection. Declared here — the
 * server half — because central cannot import integrations/billing.
 */
export const notionService = defineExternalService({
  id: "notion",
  provider: "notion",
  account: "workspace",
  hosts: ["api.notion.com"],
  consoleUrl: "https://www.notion.so/my-integrations",
  cost: {
    free: "Notion's API is free on every plan: calls are only rate-limited (about three a second per integration), never billed.",
  },
  limits: {
    uncounted:
      "Notion rate-limits each integration to about three requests a second on average (429 rate_limited past it); its callers do not send through this client yet, so no meter counts them.",
  },
});
