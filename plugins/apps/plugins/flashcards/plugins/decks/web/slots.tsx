import { useMemo, type ComponentType, type ReactElement } from "react";
import { defineDispatchSlot } from "@plugins/primitives/plugins/slot-render/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  compileDeck,
  type DeckField,
  type DeckFields,
  type DeckModel,
  type FieldSize,
  type FieldType,
} from "../core";

/** What a field type's renderer is given: one field of one card. */
export interface FieldFaceProps {
  /** The field type's id — what the slot dispatches on. */
  readonly type: string;
  readonly field: DeckField;
  /** The field's value (undefined for a render-computed field: it draws from `source`). */
  readonly value: unknown;
  /** The value of the field's `source` (a computed field's input), or undefined. */
  readonly source: unknown;
  readonly size: FieldSize;
}

/** What a field type draws besides a value, each optional. */
export interface FieldTypeParts {
  readonly type: FieldType;
  /**
   * A face as a choice in the Show / Recall pickers: a sample of the face
   * (Toki Pona's sitelen pona: "pona" in the glyphs). Absent: the field's label.
   */
  readonly Sample?: ComponentType<{ field: DeckField }>;
  /**
   * A section's `example`, drawn after its title in the section picker by
   * the type of the deck's `example` field (sitelen pona: the sentence in
   * glyphs). Absent: not drawn.
   */
  readonly Example?: ComponentType<{ example: string }>;
  /**
   * One row of an agent's reply, for a deck whose `ask.lines` names this
   * type (Toki Pona: a sentence's glyphs, the words, its English and a play
   * button). `big`: the row stands alone in its block, drawn larger.
   */
  readonly AskLine?: ComponentType<{
    text: string;
    gloss: string;
    big: boolean;
  }>;
}

/**
 * The field types, web half. OPEN: decks are data, field types are code — a
 * plugin contributes `Flashcards.FieldType({ match: type.id, type,
 * component })`, and every card is drawn field by field through
 * `<Flashcards.FieldType.Dispatch type field value source size />` (the
 * `CardFace` composition does it), never naming a type.
 */
export const Flashcards = {
  FieldType: defineDispatchSlot<FieldFaceProps, string, FieldTypeParts>({
    key: (p) => p.type,
    fallback: UnknownFieldType,
    fallbackIs: "stand-in",
    docLabel: (c) => c.type.id,
  }),
};

/** A field of a type no plugin here draws: said, never an empty card. */
function UnknownFieldType({ type }: FieldFaceProps): ReactElement {
  return <Text tone="muted">No field type “{type}” here to draw this.</Text>;
}

/** What field type `id` draws besides its values, or null when no plugin here knows it. */
export function useFieldTypeParts(): (id: string) => FieldTypeParts | null {
  const all = Flashcards.FieldType.useContributions();
  return (id) => all.find((c) => c.type.id === id) ?? null;
}

/**
 * A deck's fields compiled against the field types this page knows. Throws
 * (`DeckFieldsError`) when a type is not here: a page missing a plugin.
 */
export function useDeckModel(fields: DeckFields): DeckModel {
  const all = Flashcards.FieldType.useContributions();
  return useMemo(
    () => compileDeck(fields, (id) => all.find((c) => c.type.id === id)?.type),
    [fields, all],
  );
}
