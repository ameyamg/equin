import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { importDeckTool } from "./internal/import-tool";

export default {
  description:
    "Flashcards decks, desktop half: the flashcards_import_deck MCP tool — a whole deck from a deck document (a JSON file on this computer: the section tree with each section's cards as payloads), made the deck's content in one transaction and one history version; sections matched by title path and cards by their kind's identity, so a re-import keeps the progress of every card it still holds.",
  register: [importDeckTool],
} satisfies MachinePluginDefinition;
