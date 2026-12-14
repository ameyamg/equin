import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  figureType,
  imageType,
  keyType,
  markedType,
  numberType,
  textListType,
  textType,
} from "../core";

export default {
  description:
    "The generic Flashcards field types, server half: text, text-list, marked, figure, image, key and number declared to FlashcardsServer.FieldType, so a deck's cards are checked against them on every host (nothing is derived).",
  contributions: [
    FlashcardsServer.FieldType({ type: textType }),
    FlashcardsServer.FieldType({ type: textListType }),
    FlashcardsServer.FieldType({ type: markedType }),
    FlashcardsServer.FieldType({ type: figureType }),
    FlashcardsServer.FieldType({ type: imageType }),
    FlashcardsServer.FieldType({ type: keyType }),
    FlashcardsServer.FieldType({ type: numberType }),
  ],
} satisfies ServerPluginDefinition;
