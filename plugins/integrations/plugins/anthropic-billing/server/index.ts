import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { claudeMax, consoleCredits } from "./internal/services";

export default {
  description:
    "What Anthropic bills that no API equin holds a key for tells it: the Claude Max plan (claude-max, with its weekly limit as the plan's extra quota) and the Anthropic Console's prepaid credits (anthropic-console), declared as manual billing meters the user types — or marks as not held — on Debug → Subscriptions & quotas.",
  contributions: [ExternalService(claudeMax), ExternalService(consoleCredits)],
} satisfies ServerPluginDefinition;
