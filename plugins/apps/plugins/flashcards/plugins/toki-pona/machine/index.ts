import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { tokiPonaWriter } from "./internal/server-kind";

export default {
  description:
    "The Toki Pona card kind, desktop half: its writer (FlashcardsServer.CardKindWriter), which renders each card's sitelen sitelen picture when the card is written — olafjanssen/sitelen-sitelen-renderer's wasm (the sitelen-sitelen-renderer dependency, a pinned 4 MB download installed on first use; a write waits up to 45 s for it, then is refused), its global <style> removed; a word the renderer has no glyph for refuses the card.",
  contributions: [FlashcardsServer.CardKindWriter(tokiPonaWriter)],
} satisfies MachinePluginDefinition;
