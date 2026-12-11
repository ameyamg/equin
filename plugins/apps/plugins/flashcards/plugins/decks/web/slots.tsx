import type { ComponentType, ReactElement } from "react";
import { defineDispatchSlot } from "@plugins/primitives/plugins/slot-render/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import type { CardFaceProps, CardJson, CardKind } from "../core";

/**
 * The card kinds, web half. OPEN: decks are data, card kinds are code — a
 * kind plugin contributes `Flashcards.CardKind({ match: kind.id, kind,
 * component })`, and home and the round draw a card's face through
 * `<Flashcards.CardKind.Dispatch kind face payload derived size />`, reading a
 * kind's faces off `useCardKinds()`, never naming one.
 */
/** What else a kind draws besides a card's faces, each optional. */
export interface CardKindParts {
  readonly kind: CardKind;
  /**
   * A face as a choice in the Show / Recall pickers: a sample of the face
   * (Toki Pona: "pona" in sitelen pona). Absent: the face's label.
   */
  readonly FaceChip?: ComponentType<{ face: string }>;
  /**
   * A section's `example`, drawn after its title in the section picker
   * (Toki Pona: the sentence in sitelen pona). Absent: not drawn.
   */
  readonly NodeExample?: ComponentType<{ example: string }>;
  /**
   * A card named in a list of cards (the finish screen's "took more than
   * one try"): small, inline (Toki Pona: its sitelen pona glyph and the
   * word). Absent: the kind's `summary`.
   */
  readonly CardChip?: ComponentType<{
    payload: CardJson;
    derived: CardJson | null;
  }>;
  /**
   * The card's mark before its name in the ask thread's head (Toki Pona:
   * its sitelen pona), at the size the head gives (`font-size`). Absent:
   * the name alone.
   */
  readonly CardGlyph?: ComponentType<{ payload: CardJson }>;
  /**
   * One row of an agent's reply that the kind draws (`ask.lines`, core;
   * Toki Pona: a sentence's glyphs, the words, its English and a play
   * button). `big`: the row stands alone in its block, drawn larger.
   * Absent: the row as plain text and its gloss.
   */
  readonly AskLine?: ComponentType<{
    text: string;
    gloss: string;
    big: boolean;
  }>;
}

export const Flashcards = {
  CardKind: defineDispatchSlot<CardFaceProps, string, CardKindParts>({
    key: (p) => p.kind,
    fallback: UnknownKindFace,
    fallbackIs: "stand-in",
    docLabel: (c) => c.kind.id,
  }),
};

/** What the kind `id` draws, or null when no plugin here knows it. */
export function useCardKindParts(id: string): CardKindParts | null {
  return (
    Flashcards.CardKind.useContributions().find((c) => c.kind.id === id) ?? null
  );
}

/** Every card kind this page knows. */
export function useCardKinds(): readonly CardKind[] {
  return Flashcards.CardKind.useContributions().map((c) => c.kind);
}

/** A deck of a kind no plugin here draws: said, never an empty card. */
function UnknownKindFace({ kind }: CardFaceProps): ReactElement {
  return (
    <Text tone="muted">No card kind “{kind}” here to draw this card.</Text>
  );
}
