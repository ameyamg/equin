import { manual } from "@plugins/integrations/plugins/billing/core";
import { declareExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * The Claude Max plan the Claude CLI signs in with: its price, renewal and
 * weekly limit live on claude.ai, which has no API for them. The weekly limit
 * is the plan's `extra` quota, typed beside the price until a reader exists.
 * What equin's agents spend on it at API prices is `claude-code.api-spend`.
 */
export const claudeMax = declareExternalService({
  id: "claude-max",
  provider: "anthropic",
  account: "claude",
  transport: "none",
  consoleUrl: "https://claude.ai/settings/billing",
  cost: {
    meters: {
      plan: manual({
        kind: "plan",
        label: "Claude Max",
        why: "claude.ai has no API for a plan's price, renewal or weekly limit: type them from its billing and usage settings.",
      }),
    },
  },
  limits: {
    uncounted:
      "The plan's 5-hour session window and weekly limit: no API tells them, so the weekly one is typed with the plan (its extra quota) and the session window is not counted.",
  },
});

/**
 * Prepaid API credits on the Anthropic Console. The Admin API reports what
 * the API cost (`anthropic-api.cost-month`), not the credit balance left, so
 * the user types the balance.
 */
export const consoleCredits = declareExternalService({
  id: "anthropic-console",
  provider: "anthropic",
  account: "console",
  transport: "none",
  consoleUrl: "https://console.anthropic.com/settings/billing",
  cost: {
    meters: {
      credits: manual({
        kind: "balance",
        label: "Anthropic Console credits",
        why: "No Anthropic API reports the credit balance (the Admin API reports only what was spent, read as Anthropic API this month): type it from the Console's billing page.",
      }),
    },
  },
  limits: {
    none: "A credit equin never calls: the API's own rate limits are per model and per organisation tier, and equin's Claude Code runs on the Max plan, not these credits.",
  },
});
