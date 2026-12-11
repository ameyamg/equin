import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { interviewFormat, qaKind } from "../core";

export default {
  description:
    "The question & answer card kind, server half: the kind a deck may be (its payload checked on every write — the answer's marks, the figure's allow-list); it derives nothing; and the interview-flashcards/v2 source format flashcards_import_deck reads as is (the tree and its cards converted to a deck document, a card's id its key).",
  contributions: [
    FlashcardsServer.CardKind({ kind: qaKind }),
    FlashcardsServer.SourceFormat({ format: interviewFormat }),
  ],
} satisfies ServerPluginDefinition;
