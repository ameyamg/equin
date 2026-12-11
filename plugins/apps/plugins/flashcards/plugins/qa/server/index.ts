import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { qaKind } from "../core";

export default {
  description:
    "The question & answer card kind, server half: the kind a deck may be (its payload checked on every write — the answer's marks, the figure's allow-list); it derives nothing.",
  contributions: [FlashcardsServer.CardKind({ kind: qaKind })],
} satisfies ServerPluginDefinition;
