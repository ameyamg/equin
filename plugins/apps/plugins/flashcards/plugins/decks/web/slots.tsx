import type { ReactElement } from "react";
import { defineDispatchSlot } from "@plugins/primitives/plugins/slot-render/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import type { CardFaceProps, CardKind } from "../core";

/**
 * The card kinds, web half. OPEN: decks are data, card kinds are code — a
 * kind plugin contributes `Flashcards.CardKind({ match: kind.id, kind,
 * component })`, and home and the round draw a card's face through
 * `<Flashcards.CardKind.Dispatch kind face payload derived size />`, reading a
 * kind's faces off `useCardKinds()`, never naming one.
 */
export const Flashcards = {
  CardKind: defineDispatchSlot<CardFaceProps, string, { kind: CardKind }>({
    key: (p) => p.kind,
    fallback: UnknownKindFace,
    fallbackIs: "stand-in",
    docLabel: (c) => c.kind.id,
  }),
};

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
