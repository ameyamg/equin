import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * Hooktheory's API (TheoryTab trends and sections), reached by this
 * plugin's client and by central's sign-in (auth/hooktheory).
 */
export const hooktheoryService = defineExternalService({
  id: "hooktheory",
  provider: "hooktheory",
  account: "user",
  hosts: ["api.hooktheory.com"],
  consoleUrl: "https://www.hooktheory.com/",
  billing: {
    free: "Hooktheory's API charges nothing per call: it reads with the user's own Hooktheory account (any plan, the free one included).",
  },
});
