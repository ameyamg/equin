import { manual } from "@plugins/integrations/plugins/billing/core";
import { declareExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * Google AI Pro, a Google One plan: billed to the Google account, read by no
 * API equin can call. The user types its price and renewal.
 */
export const googleAiPro = declareExternalService({
  id: "google-ai-pro",
  provider: "google",
  account: "google-one",
  transport: "none",
  consoleUrl: "https://one.google.com/settings",
  cost: {
    meters: {
      plan: manual({
        kind: "plan",
        label: "Google AI Pro",
        why: "Google One has no API for a plan's price or renewal: type them from its settings page.",
      }),
    },
  },
  limits: {
    none: "A plan equin never calls: nothing limits equin's calls through it.",
  },
});

/**
 * The Google Developer Program's Cloud credit: granted each month to a Cloud
 * billing account, spent by its Cloud usage. The Cloud Billing API exposes no
 * credit balance, so the user types what is left (and when it expires) from
 * the billing account's Credits page — asked again each month, as the credit
 * is granted anew. Once a Cloud spend meter exists (the BigQuery billing
 * export, a later phase), the credit's left will draw from it.
 */
export const cloudCredit = declareExternalService({
  id: "google-cloud-credit",
  provider: "google",
  account: "cloud-billing",
  transport: "none",
  consoleUrl: "https://console.cloud.google.com/billing",
  cost: {
    meters: {
      "developer-program": manual({
        kind: "balance",
        label: "Developer Program Cloud credit",
        why: "The Cloud Billing API exposes no credit balance: open the billing account's Credits page and type what is left.",
        confirmEveryDays: 31,
      }),
    },
  },
  limits: {
    none: "A credit equin never calls: it is drawn down by the Cloud usage of the billing account's projects, whose own limits are their services'.",
  },
});
