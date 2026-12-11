import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Isle } from "@plugins/apps/plugins/isle/plugins/buildings/web";
import { flashcardsApp } from "@plugins/apps/plugins/flashcards/plugins/shell/core";
import { memoryCottage } from "../core";

export default {
  description:
    "Flashcards' building on Isle: the memory cottage — a half-timbered scholar's cottage under a persimmon-clay roof, the app's mark over its teal door, where a great flashcard on the ridge turns over from the word to its meaning and a drawer of the card cabinet in the yard slides out and home.",
  contributions: [
    Isle.Building({ app: flashcardsApp, building: memoryCottage }),
  ],
} satisfies PluginDefinition;
