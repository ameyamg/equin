import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Auth } from "@plugins/auth/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { ANTHROPIC_ADMIN_PROVIDER_ID } from "../core";
import { AnthropicAdminSetup } from "./components/anthropic-admin-setup";

export default {
  description:
    "Anthropic Admin Accounts row: create an Admin key in the Console (organization admins only) and paste it, inline in its Accounts pane; central accepts it only once the Admin API answers with it.",
  contributions: [
    Auth.Provider({
      id: ANTHROPIC_ADMIN_PROVIDER_ID,
      name: "Anthropic Admin",
      description:
        "Admin API key equin reads the organization's API cost report with (Debug → Subscriptions & quotas).",
      icon: symbol("key"),
      setup: { kind: "steps", component: AnthropicAdminSetup },
    }),
  ],
} satisfies PluginDefinition;
