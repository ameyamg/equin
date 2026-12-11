import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  writeFlashcardsFixture,
  type FixtureHost,
} from "./internal/write-decks";

export default {
  description:
    "Flashcards fixtures, server half: writeFlashcardsFixture writes each deck through the decks' import path (importDeck: every payload checked by the deck's kind as the host declares it — a kind it does not declare refuses the seed —, deriving what the host's writer derives (a browser host has no Toki Pona writer: its cards get no sitelen sitelen picture), one transaction, one history version), then plays the deck's rounds through the round endpoints on the given host, each queue head answered until the queue is empty. Derives nothing else.",
} satisfies ServerPluginDefinition;
