import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ImageGen } from "@plugins/media/plugins/image-gen/plugins/providers/server";
import {
  BillingAdapter,
  ExternalService,
} from "@plugins/integrations/plugins/billing/server";
import { geminiBillingAdapter, geminiService } from "./internal/billing";
import { googleImageProvider } from "./internal/provider";

export default {
  description:
    "Google's Nano Banana image models (Nano Banana 3, Nano Banana Pro) as one ImageGen.Provider, called directly on the Gemini API's Interactions endpoint with the user's Gemini API key — so generations bill the key's Google Cloud project, where a Google AI Pro / Ultra plan's monthly credit pays first. Generate and edit with up to 14 reference images, multi-turn continuation through Google's stored interaction ids, one bounded call per image, cost computed from each interaction's token usage. Declares the Gemini API as the paid external service gemini, every call sent through its client; its image-spend meter is this month's Google requests in image_gen_requests (recorded cost, else the estimate), read by its billing adapter.",
  contributions: [
    ImageGen.Provider(googleImageProvider),
    ExternalService(geminiService),
    BillingAdapter(geminiBillingAdapter),
  ],
} satisfies ServerPluginDefinition;
