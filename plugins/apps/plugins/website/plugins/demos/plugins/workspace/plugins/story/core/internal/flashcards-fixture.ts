import { z } from "zod";
import { DeckDocumentSchema } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { QA_DECK } from "@plugins/apps/plugins/flashcards/plugins/qa/core";
import { TOKI_PONA_DECK } from "@plugins/apps/plugins/flashcards/plugins/toki-pona/core";
import type { FlashcardsFixture } from "@plugins/apps/plugins/flashcards/plugins/fixtures/core";
import {
  CONTINENTS,
  PORTUGUESE_DECK,
  WORLD_FLAGS_DECK,
  worldFlagsDeck,
} from "./flashcards";

/**
 * `data/flashcards/toki-pona.json`, as `workspace/scripts/export-toki-pona.ts`
 * writes it from main's deck: the course's document, in the deck's fields.
 * No sitelen sitelen pictures: the demo's course shows sitelen pona only.
 */
const TokiPonaExportSchema = z.object({ document: DeckDocumentSchema });

/**
 * Demo's Flashcards, from the demo's `data/flashcards/` files (path below it
 * → bytes): the Toki Pona course (main's, in sitelen pona only — no sitelen
 * sitelen pictures), a few rounds into its first words; Portuguese for the
 * Lisbon trip, one round in; and World flags (its flags read from
 * `flags/<code>.svg`), every continent picked, untouched. Oldest first, so
 * Home lists Toki Pona first.
 */
export function demoFlashcards(
  files: Readonly<Record<string, Uint8Array>>,
): FlashcardsFixture {
  const text = (path: string): string => {
    const bytes = files[path];
    if (bytes === undefined)
      throw new Error(`[demo flashcards] no data/flashcards/${path}`);
    return new TextDecoder().decode(bytes);
  };
  const tokiPona = TokiPonaExportSchema.parse(
    JSON.parse(text("toki-pona.json")),
  );
  const flags = worldFlagsDeck(text);
  return {
    decks: [
      {
        name: "Toki Pona",
        fields: TOKI_PONA_DECK,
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
        fields: QA_DECK,
        document: PORTUGUESE_DECK.document,
        rounds: [
          { mode: "new", size: 8, answers: ["right", "wrong", "right"] },
        ],
      },
      {
        name: flags.name,
        fields: WORLD_FLAGS_DECK,
        document: flags.document,
        picked: CONTINENTS,
      },
    ],
  };
}
