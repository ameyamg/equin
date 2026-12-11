import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  BillingReader,
  ExternalService,
} from "@plugins/integrations/plugins/billing/server";
import { anthropicApi, anthropicApiCostReader } from "./internal/api-cost";
import { claudeMax, consoleCredits } from "./internal/services";

export default {
  description:
    "What Anthropic bills that no API equin holds a key for tells it: the Claude Max plan (claude-max, with its weekly limit as the plan's extra quota) and the Anthropic Console's prepaid credits (anthropic-console), declared as manual billing meters the user types — or marks as not held — on Debug → Subscriptions & quotas; and the Claude API the Console organization pays for (anthropic-api, api.anthropic.com): its cost this UTC month, a live meter read every 6 h from the Admin API's cost report (GET /v1/organizations/cost_report, daily buckets, amounts in cents) with the Anthropic Admin key (auth/anthropic-admin) — no key is no-credential, a refused key refused.",
  contributions: [
    ExternalService(claudeMax),
    ExternalService(consoleCredits),
    ExternalService(anthropicApi),
    BillingReader(anthropicApiCostReader),
  ],
} satisfies ServerPluginDefinition;
