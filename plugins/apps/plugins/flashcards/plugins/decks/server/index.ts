import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import { cardIdKind, deckIdKind, nodeIdKind } from "../core";
import { deckHistorySource } from "./internal/history";
import { deckResourceContributions } from "./internal/resources";
import { readDeckTool, writeDeckTool } from "./internal/tools";

export {
  _flashcardsCards,
  _flashcardsDecks,
  _flashcardsNodes,
  _flashcardsPlacements,
} from "./internal/tables";
export {
  CardKindUnavailableError,
  FlashcardsServer,
  type DeriveResult,
  type ServerCardKind,
} from "./internal/card-kinds";

export default {
  description:
    "Flashcards decks, the record: the flashcards_decks / flashcards_nodes / flashcards_cards / flashcards_placements tables (a card belongs to its deck and sits in one or more of its sections — one card, one memory, however many sections hold it), served live (flashcards.decks, .nodes and .placements per deck, .cards as a window and by id); FlashcardsServer.CardKind, every card kind's server half (its payload check and what it derives on write); the flashcards_read_deck and flashcards_write_deck MCP tools (ops in order, one transaction, every payload checked and derived before any row is written); and the deck history source (every tool write a version, restorable).",
  contributions: [
    IdKinds.Kind({ kind: deckIdKind }),
    IdKinds.Kind({ kind: nodeIdKind }),
    IdKinds.Kind({ kind: cardIdKind }),
    ...deckResourceContributions,
  ],
  register: [deckHistorySource, readDeckTool, writeDeckTool],
} satisfies ServerPluginDefinition;
