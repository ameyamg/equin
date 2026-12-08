import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Auth } from "@plugins/auth/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { RUNWARE_PROVIDER_ID } from "../core";
import { RunwareSetup } from "./components/runware-setup";

export default {
  description:
    "Runware Accounts row: create an API key, add funds, and paste the key, inline in its Accounts pane; central accepts it only once Runware knows it.",
  contributions: [
    Auth.Provider({
      id: RUNWARE_PROVIDER_ID,
      name: "Runware",
      description:
        "API key image generation calls Runware with (Nano Banana, GPT Image, FLUX).",
      icon: symbol("image"),
      setup: { kind: "steps", component: RunwareSetup },
    }),
  ],
} satisfies PluginDefinition;
