import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { resendService } from "./internal/service";

export {
  sendEmail,
  type ResendAnswer,
  type ResendEmail,
  type ResendSendResult,
} from "./internal/send-email";

export default {
  description:
    "Resend client: sendEmail(apiKey, email) makes one POST to Resend's emails API (from, to, reply-to, subject, plain text, optional tags Resend echoes on its webhook events) through its metered external service — every send counts on the free plan's quotas (3,000 emails a month, 100 a day, UTC) and is refused, unsent, once either is spent — and answers { ok: true, id }, { ok: false, status, error } with Resend's own words, or the quota refusal; no answer at all throws. Takes the key per call; never touches auth or storage.",
  contributions: [ExternalService(resendService)],
} satisfies ServerPluginDefinition;
