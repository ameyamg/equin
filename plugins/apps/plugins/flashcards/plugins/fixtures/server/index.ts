import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  writeFlashcardsFixture,
  type FixtureHost,
} from "./internal/write-decks";

export default {
  description:
    "Flashcards fixtures, server half: writeFlashcardsFixture writes each deck through the decks' import path (importDeck: every payload checked by the deck's fields, one transaction, one history version), a field made on the computer left unfilled where the host has none (Toki Pona's sitelen sitelen picture on a browser host), then plays the deck's rounds through the round endpoints on the given host, each queue head answered until the queue is empty. Derives nothing else.",
} satisfies ServerPluginDefinition;
