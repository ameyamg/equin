import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { importDeckTool } from "./internal/import-tool";

export default {
  description:
    "Flashcards decks, desktop half: the flashcards_import_deck MCP tool — a whole deck from a JSON file on this computer — a deck document (the section tree with each section's cards as payloads) or a file in a source format a plugin declares (FlashcardsServer.SourceFormat, by its `format` field), made the deck's content in one transaction and one history version; sections matched by title path and cards by their deck's identity fields, so a re-import keeps the progress of every card it still holds; cards are removed only when the call states their exact count (removeCards).",
  register: [importDeckTool],
} satisfies MachinePluginDefinition;
