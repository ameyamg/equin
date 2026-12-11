import { day, month, quota } from "@plugins/integrations/plugins/billing/core";
import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * Resend, on its free plan: 3,000 emails a month and 100 a day, both counted
 * on UTC (Resend's own clock). Every send charges both; once either is spent
 * the send is refused until it starts over — a paid plan is the user's call,
 * never an overage the app runs into.
 */
export const resendService = defineExternalService({
  id: "resend",
  provider: "resend",
  account: "team",
  hosts: ["api.resend.com"],
  consoleUrl: "https://resend.com/settings/billing",
  cost: {
    free: "Resend's free plan: 3,000 emails a month and 100 a day (its limits), no card on file — a call past them is refused, never billed.",
  },
  limits: {
    meters: {
      "emails-month": quota({
        label: "Emails this month",
        unit: "emails",
        limit: 3000,
        period: month("UTC"),
        onLimit: "block",
      }),
      "emails-day": quota({
        label: "Emails today",
        unit: "emails",
        limit: 100,
        period: day("UTC"),
        onLimit: "block",
      }),
    },
  },
});
