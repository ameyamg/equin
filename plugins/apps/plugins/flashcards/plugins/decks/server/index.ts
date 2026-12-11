import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import {
  cardIdKind,
  deckIdKind,
  nodeIdKind,
  updateDeckSettingsEndpoint,
} from "../core";
import { deckHistorySource } from "./internal/history";
import { deckResourceContributions } from "./internal/resources";
import { handleUpdateDeckSettings } from "./internal/settings";
import { readDeckTool, writeDeckTool } from "./internal/tools";

export {
  _flashcardsCards,
  _flashcardsDecks,
  _flashcardsNodes,
  _flashcardsPlacements,
} from "./internal/tables";
export {
  CardKindUnavailableError,
  cardKindOf,
  deriveAll,
  FlashcardsServer,
  type CardKindWriterSpec,
  type DeriveResult,
  type GenerateAnswer,
  type GenerateInput,
  type RefusedCard,
  type ServerCardKind,
  sourceFormatOf,
  sourceFormats,
} from "./internal/card-kinds";
export {
  deckChanges,
  importDeck,
  readDeckState,
  writeDeck,
  type ImportDeckInput,
  type ImportDeckOutcome,
  type WriteDeckInput,
  type WriteDeckOutcome,
} from "./internal/write";
export type { CardState, DeckState, NodeState } from "./internal/state";
export type { DeckOp } from "./internal/ops";

export default {
  description:
    "Flashcards decks, the record: the flashcards_decks / flashcards_nodes / flashcards_cards / flashcards_placements tables (a card belongs to its deck and sits in one or more of its sections — one card, one memory, however many sections hold it), served live (flashcards.decks, .nodes and .placements per deck, .cards as a window and by id); FlashcardsServer.CardKind, every card kind a deck may be (its payload check, identity and faces — on every host), and FlashcardsServer.CardKindWriter, what a kind computes when its cards are written, where that can run (derived data, generated cards); the flashcards_read_deck and flashcards_write_deck MCP tools (ops in order, one transaction, every payload checked and derived before any row is written); the deck history source (every tool write a version, restorable); and the deck settings endpoint (picked sections, shown / recalled faces — the deck's direction — round size, last mode).",
  httpRoutes: {
    [updateDeckSettingsEndpoint.route]: handleUpdateDeckSettings,
  },
  contributions: [
    IdKinds.Kind({ kind: deckIdKind }),
    IdKinds.Kind({ kind: nodeIdKind }),
    IdKinds.Kind({ kind: cardIdKind }),
    ...deckResourceContributions,
  ],
  register: [deckHistorySource, readDeckTool, writeDeckTool],
} satisfies ServerPluginDefinition;
