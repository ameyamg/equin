import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Auth } from "@plugins/auth/web";
import { brand } from "@plugins/ui/plugins/icons/core";
import { GEMINI_PROVIDER_ID } from "../core";
import { GeminiSetup } from "./components/gemini-setup";

export default {
  description:
    "Gemini API Accounts row: claim the Google AI plan's monthly credit, make a paid AI Studio key and paste it, inline in its Accounts pane; central accepts it only once the Gemini API answers with it.",
  contributions: [
    Auth.Provider({
      id: GEMINI_PROVIDER_ID,
      name: "Gemini API key",
      service: "Google",
      description:
        "Key image generation calls Google's Nano Banana models with, billed to its Cloud project (a Google AI Pro plan's monthly credit pays first).",
      icon: brand("googlegemini"),
      setup: { kind: "steps", component: GeminiSetup },
    }),
  ],
} satisfies PluginDefinition;
