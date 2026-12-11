import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  writeFlashcardsFixture,
  type FixtureHost,
} from "./internal/write-decks";

export default {
  description:
    "Flashcards fixtures, server half: writeFlashcardsFixture writes each deck through the decks' import path (importDeck: every payload checked by the deck's kind, one transaction, one history version), with the kind's core alone (deriving nothing: Toki Pona's cards get no sitelen sitelen picture) so a host without the kind's server half — a browser host — writes them, then plays the deck's rounds through the round endpoints on the given host, each queue head answered until the queue is empty. Derives nothing else.",
} satisfies ServerPluginDefinition;
