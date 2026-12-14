import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { interviewFormat, QA_DECK } from "../core";

export default {
  description:
    "Question & answer decks, server half: the question-answer template (`create: { template: \"question-answer\" }` — a question, a marked answer, figures above either, Explain and Details folded, a key, term, difficulty and tags kept) and the interview-flashcards/v2 source format flashcards_import_deck reads as is (the tree and its cards converted to a deck document, a card's id its key; a deck it creates gets the template's fields).",
  contributions: [
    FlashcardsServer.Template({
      template: {
        id: "question-answer",
        label: "Question & answer",
        fields: QA_DECK,
      },
    }),
    FlashcardsServer.SourceFormat({ format: interviewFormat }),
  ],
} satisfies ServerPluginDefinition;
