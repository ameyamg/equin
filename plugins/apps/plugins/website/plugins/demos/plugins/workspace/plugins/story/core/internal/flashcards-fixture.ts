import { z } from "zod";
import { DeckDocumentSchema } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { qaKind } from "@plugins/apps/plugins/flashcards/plugins/qa/core";
import { tokiPonaKind } from "@plugins/apps/plugins/flashcards/plugins/toki-pona/core";
import type { FlashcardsFixture } from "@plugins/apps/plugins/flashcards/plugins/fixtures/core";
import { CAPITALS_DECK, PORTUGUESE_DECK } from "./flashcards";

/**
 * `data/flashcards/toki-pona.json`, as `workspace/scripts/export-toki-pona.ts`
 * writes it from main's deck: the course's document. No sitelen sitelen
 * pictures: the demo's course shows sitelen pona only.
 */
const TokiPonaExportSchema = z.object({ document: DeckDocumentSchema });

/**
 * Demo's Flashcards: the Toki Pona course (main's, in sitelen pona only —
 * no sitelen sitelen pictures), a few rounds into its first words; Portuguese for the Lisbon
 * trip, one round in; and World capitals, its flags drawn as figures,
 * untouched. Oldest first, so Home lists Toki Pona first.
 */
export function demoFlashcards(tokiPonaJson: Uint8Array): FlashcardsFixture {
  const tokiPona = TokiPonaExportSchema.parse(
    JSON.parse(new TextDecoder().decode(tokiPonaJson)),
  );
  return {
    decks: [
      {
        name: "Toki Pona",
        kind: tokiPonaKind,
        document: tokiPona.document,
        rounds: [
          {
            mode: "new",
            size: 12,
            answers: ["right", "right", "wrong", "shaky"],
          },
          {
            mode: "new",
            size: 12,
            answers: ["right", "shaky", "right", "wrong", "right"],
          },
        ],
      },
      {
        name: PORTUGUESE_DECK.name,
        kind: qaKind,
        document: PORTUGUESE_DECK.document,
        rounds: [
          { mode: "new", size: 8, answers: ["right", "wrong", "right"] },
        ],
      },
      {
        name: CAPITALS_DECK.name,
        kind: qaKind,
        document: CAPITALS_DECK.document,
      },
    ],
  };
}
