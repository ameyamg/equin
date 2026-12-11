import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { gmailService } from "./internal/service";

export {
  createGmailClient,
  type GmailClient,
  type GmailHistoryPage,
  type GmailHistoryType,
  type GmailLabelChange,
  type GmailLabelInput,
  type GmailListQuery,
  type GmailOutgoing,
  type GmailReadFormat,
  type GmailThreadFormat,
} from "./internal/client";
export {
  GMAIL_API_ROOT,
  type GmailBatchResult,
  type GmailCallOptions,
  type GmailTransportOptions,
} from "./internal/transport";

export { gmailPacerMeter, gmailService } from "./internal/service";

export default {
  description:
    "Stateless typed Gmail REST client: createGmailClient({ accessToken, pacer }) — profile, labels, threads, messages, history (an expired cursor is a typed outcome), drafts, send (multipart upload), attachments, modify and watch; reads batched ≤20 per HTTP request (past that Google refuses parts for rate) with a per-id result; every call charged on the account's quota pacer before it is sent and retried within a bound on Google's 429 / 5xx / rate-limit 403; every answer zod-parsed. Declares the gmail external service (free; limits: user-rate 6,000 units per user per minute and project-rate 1,200,000 per project per minute, rate meters the pacer feeds through gmailPacerMeter: each charge, and the demand of a call a full minute held); every request goes through its client, so a rate refusal — a whole request's or a batch part's — files billing-refused.",
  contributions: [ExternalService(gmailService)],
} satisfies ServerPluginDefinition;
