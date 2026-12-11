import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { homePane } from "./panes";

export default {
  description:
    "The Flashcards home pane, the app's index (/flashcards): a page in the prototype's home column. Empty for now; the decks, what a round asks and Play come with the decks.",
  contributions: [Pane.Register({ pane: homePane })],
  slots: { "flashcards-home": homePane },
} satisfies PluginDefinition;
