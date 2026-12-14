import type { DeckDocument } from "./deck-document";
import type { DeckFields } from "./fields";

/** What a source format made of a file: the deck document, or why it is not one. */
export type SourceConversion =
  | { readonly ok: true; readonly document: DeckDocument }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * A file format a deck is imported from, besides the deck document itself:
 * a file that names it in its top-level `"format"` field
 * (`"interview-flashcards/v2"`) is converted to a deck document by its
 * `toDocument` — pure and tested in the plugin declaring it, so re-importing an
 * updated file needs no converter of the agent's own. Contributed with
 * `FlashcardsServer.SourceFormat`.
 */
export interface DeckSourceFormat {
  /** The value of the file's `"format"` field. */
  readonly id: string;
  /** What its cards are: the fields a deck it creates gets (its cards are checked by the deck's own). */
  readonly fields: DeckFields;
  /** One line for the import tool: what the format is. */
  readonly label: string;
  /** The whole parsed file in, the deck document out. Pure. */
  readonly toDocument: (file: unknown) => SourceConversion;
}
