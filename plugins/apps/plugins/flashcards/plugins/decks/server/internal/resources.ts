import { serveCollection } from "@plugins/network/plugins/live/server";
import {
  flashcardsCards,
  flashcardsDecks,
  flashcardsNodes,
  flashcardsPlacements,
} from "../../core";
import {
  _flashcardsCards,
  _flashcardsDecks,
  _flashcardsNodes,
  _flashcardsPlacements,
} from "./tables";

export const decksServed = serveCollection(flashcardsDecks, {
  from: _flashcardsDecks,
});
export const nodesServed = serveCollection(flashcardsNodes, {
  from: _flashcardsNodes,
});
export const placementsServed = serveCollection(flashcardsPlacements, {
  from: _flashcardsPlacements,
});
export const cardsServed = serveCollection(flashcardsCards, {
  from: _flashcardsCards,
});

export const deckResourceContributions = [
  ...decksServed.declare,
  ...nodesServed.declare,
  ...placementsServed.declare,
  ...cardsServed.declare,
];
