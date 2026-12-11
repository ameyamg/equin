import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import { cardIdKind, deckIdKind, nodeIdKind } from "../core";
import { Flashcards } from "./slots";

export {
  Flashcards,
  useCardKindParts,
  useCardKinds,
  type CardKindParts,
} from "./slots";

export default {
  description:
    "Flashcards decks, web half: registers the fcdeck / fcnode / fccard id kinds and owns Flashcards.CardKind — every card kind's face renderer, dispatched on the kind id (with the kind's faces beside it, read through useCardKinds).",
  contributions: [
    IdKinds.Kind({ kind: deckIdKind }),
    IdKinds.Kind({ kind: nodeIdKind }),
    IdKinds.Kind({ kind: cardIdKind }),
  ],
  slots: { cardKind: Flashcards.CardKind },
} satisfies PluginDefinition;
