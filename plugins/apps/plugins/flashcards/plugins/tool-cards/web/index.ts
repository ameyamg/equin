import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { agentToolName } from "@plugins/infra/plugins/mcp/core";
import {
  ImportDeckInputSchema,
  ImportDeckView,
  ReadDeckInputSchema,
  ReadDeckView,
  WriteDeckInputSchema,
  WriteDeckView,
} from "./components/deck-tool-views";

export default {
  description:
    "The Flashcards deck tools' cards in a conversation's transcript, each drawn from the tool's typed answer (the decks core's format/read pair, so the card cannot drift from what the tool says): flashcards_read_deck (the deck's name and card count in the row — or the number of decks; inside, the section tree with each section's card count, example and notes, and its cards with the other sections holding them, or the decks one per line), flashcards_write_deck (the deck's name and what changed — cards added, edited, placed, removed, or nothing changed; inside, the ops the call sent and the ids its $refs got) and flashcards_import_deck (the deck's name and what changed; inside, what the deck holds now, how many cards kept their progress, and the file). A refusal — a write's per-op problems, an import that would remove cards — or a missing deck turns the card to its error tone, open on the tool's reasons.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: agentToolName("flashcards_read_deck"),
      icon: symbol("style"),
      input: ReadDeckInputSchema,
      component: ReadDeckView,
    }),
    JsonlViewerTool.Renderer({
      match: agentToolName("flashcards_write_deck"),
      icon: symbol("edit"),
      input: WriteDeckInputSchema,
      component: WriteDeckView,
    }),
    JsonlViewerTool.Renderer({
      match: agentToolName("flashcards_import_deck"),
      icon: symbol("upload-file"),
      input: ImportDeckInputSchema,
      component: ImportDeckView,
    }),
  ],
} satisfies PluginDefinition;
