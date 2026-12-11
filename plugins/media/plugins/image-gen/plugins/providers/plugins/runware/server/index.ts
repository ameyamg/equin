import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ImageGen } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import {
  BillingAdapter,
  BillingReader,
  ExternalService,
} from "@plugins/integrations/plugins/billing/server";
import { runwareImageProvider } from "./internal/provider";
import {
  runwareBalanceReader,
  runwareBillingAdapter,
  runwareService,
} from "./internal/billing";

export default {
  description:
    "Runware as an image provider (ImageGen.Provider \"runware\"): the curated launch models — Nano Banana 3, GPT Image 2.6, FLUX 3 — each at every aspect ratio from 21:9 to 9:16 (~1 MP), generated and edited (reference images as data URIs) through one sync imageInference task per request, bounded by an awake-time deadline, never resent: a task still running past Runware's 120 s window (or our deadline, or a dropped connection) is handed off by its UUID and collected with getResponse (1 s, ×1.5, at most 10 s between checks — Runware has no change signal a desktop can receive). Each image's size is read from its bytes; a partial batch keeps the images made and fails the rest with Runware's error; Runware's errors map to the contract's ProviderError (401 key-refused, 402 out-of-credit, rejectedContent content-rejected, request errors invalid-request, the rest — 403 included — provider-failed with Runware's retryable); the cost is Runware's own (0 for a request refused before it ran, null when unknown). The key is the Runware account in Settings → Accounts. Every call goes through the runware external service's client (api.runware.ai and *.runware.ai); its billing meters are the live balance (accountManagement / getDetails, every 6 h) and this UTC month's spend, adapted from image-gen's request ledger (each Runware request's cost, or its estimate while unknown).",
  contributions: [
    ImageGen.Provider(runwareImageProvider),
    ExternalService(runwareService),
    BillingReader(runwareBalanceReader),
    BillingAdapter(runwareBillingAdapter),
  ],
} satisfies ServerPluginDefinition;
