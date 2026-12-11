import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { googleAiPro, cloudCredit } from "./internal/services";

export default {
  description:
    "What Google bills that no Google API tells equin: the Google AI Pro plan (google-ai-pro, on the Google One account) and the Google Developer Program's monthly Cloud credit (google-cloud-credit, on a Cloud billing account, asked again every 31 days), declared as manual billing meters the user types — or marks as not held — on Debug → Subscriptions & quotas.",
  contributions: [ExternalService(googleAiPro), ExternalService(cloudCredit)],
} satisfies ServerPluginDefinition;
