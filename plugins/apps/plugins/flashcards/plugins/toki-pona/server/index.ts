import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { tokiPonaKind } from "../core";

export default {
  description:
    "The Toki Pona card kind, server half: the kind a deck may be (its payload checked on every write, its faces checked by the deck settings) on every host that serves decks — the website's demo included. Its sitelen sitelen picture and its generated sentences are the machine half's (FlashcardsServer.CardKindWriter): on a host without the computer its cards are written without a picture and show sitelen pona.",
  contributions: [FlashcardsServer.CardKind({ kind: tokiPonaKind })],
} satisfies ServerPluginDefinition;
