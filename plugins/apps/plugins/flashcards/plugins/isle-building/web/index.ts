import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Isle } from "@plugins/apps/plugins/isle/plugins/buildings/web";
import { flashcardsApp } from "@plugins/apps/plugins/flashcards/plugins/shell/core";
import { cardBox } from "../core";

export default {
  description:
    "Flashcards' building on Isle: the card box — a great index-card box in night-dark lacquer with its lid thrown back, cream cards standing in it between coloured dividers, a persimmon door in its front. Every so often a card rises out of the front, shows a sitelen pona glyph, turns over to its meaning and is filed further back to rest (or, missed, dropped back in front).",
  contributions: [Isle.Building({ app: flashcardsApp, building: cardBox })],
} satisfies PluginDefinition;
