import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Icons } from "@plugins/ui/plugins/icons/web";
import { flashcardsIcons } from "../core";

export default {
  description:
    "Contributes the flashcards icon family (flashcardsIcons) to Icons.Family, so a scope whose iconFamily is flashcards — the Flashcards theme's — draws its glyphs.",
  contributions: [Icons.Family({ family: flashcardsIcons })],
} satisfies PluginDefinition;
