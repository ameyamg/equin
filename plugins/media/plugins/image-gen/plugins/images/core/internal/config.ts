import { defineConfig } from "@plugins/config_v2/core";
import { floatField } from "@plugins/fields/plugins/float/plugins/config/core";
import { stringListField } from "@plugins/fields/plugins/string-list/plugins/config/core";

/** The monthly image budget the user chose (D4). */
export const DEFAULT_MONTHLY_BUDGET_USD = 20;

/**
 * The model a request uses when its caller names none, in order of
 * preference: the first id the catalog lists wins. A preference, as data — no
 * code names a provider: Nano Banana from Google directly (the user's Google
 * Cloud credits) when that provider is installed, else the same model through
 * Runware.
 */
export const DEFAULT_PREFERRED_MODELS = [
  "google/gemini-nano-banana-3",
  "runware/google:gemini-nano-banana@3",
];

/**
 * Image generation's settings (Settings → Config → Image generation): the
 * default model preference and the monthly spend cap every request — the
 * tool's and the Studio's — is checked against.
 */
export const imageGenConfig = defineConfig({
  name: "image-gen",
  fields: {
    preferredModels: stringListField({
      label: "Default model (in order of preference)",
      description:
        "Model ids (<provider>/<model>), most preferred first. A request that names no model uses the first one listed in the image model catalog.",
      default: DEFAULT_PREFERRED_MODELS,
    }),
    monthlyBudgetUsd: floatField({
      label: "Monthly budget (USD)",
      description:
        "The most image generation may cost per calendar month (UTC). A request whose estimate would take the month past it is refused.",
      default: DEFAULT_MONTHLY_BUDGET_USD,
      min: 0,
    }),
  },
});
