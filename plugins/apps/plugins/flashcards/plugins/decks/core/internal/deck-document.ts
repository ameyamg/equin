import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import {
  CARDS_PER_DECK_MAX,
  NODES_PER_DECK_MAX,
  PLACEMENTS_PER_DECK_MAX,
} from "./entity";

/** One section of a deck document, with its sub-sections and its cards in order. */
export interface DeckDocumentSection {
  title: string;
  example?: string | null | undefined;
  notes?: string | null | undefined;
  sections?: DeckDocumentSection[] | undefined;
  /** Card payloads (the deck's kind's), in order. A card in two sections is written in both. */
  cards?: unknown[] | undefined;
}

const SectionSchema: z.ZodType<DeckDocumentSection> = z.lazy(() =>
  z.object({
    title: z.string().trim().min(1).max(200),
    example: z.string().trim().max(4000).nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
    sections: cappedList(SectionSchema, { max: NODES_PER_DECK_MAX }).optional(),
    cards: cappedList(z.unknown(), { max: PLACEMENTS_PER_DECK_MAX }).optional(),
  }),
);

/**
 * A whole deck's content as one JSON document — what `flashcards_import_deck`
 * reads from a file: the section tree in order, each section's cards as
 * payloads of the deck's kind. Importing makes the deck exactly this:
 * sections are matched by their title path, cards by their kind's identity
 * (the same card keeps its id, so its memory), what the document no longer
 * holds is removed.
 */
export const DeckDocumentSchema = z.object({
  sections: cappedList(SectionSchema, { max: NODES_PER_DECK_MAX }),
});
export type DeckDocument = z.infer<typeof DeckDocumentSchema>;

/** The bounds an import is held to (the deck's own). */
export const DECK_DOCUMENT_BOUNDS = {
  sections: NODES_PER_DECK_MAX,
  cards: CARDS_PER_DECK_MAX,
  placements: PLACEMENTS_PER_DECK_MAX,
} as const;
