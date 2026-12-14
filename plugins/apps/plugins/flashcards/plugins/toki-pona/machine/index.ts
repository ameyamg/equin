import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  sitelenSitelenDerive,
  tokiPonaSentences,
} from "./internal/contributions";

export default {
  description:
    "The Toki Pona field types, desktop half: the sitelen-sitelen derive, which renders each card's sitelen sitelen picture when the card is written — olafjanssen/sitelen-sitelen-renderer's wasm (the sitelen-sitelen-renderer dependency, a pinned 4 MB download installed on first use; a write waits up to 45 s for it, then is refused), its global <style> removed; a word the renderer has no glyph for refuses the card — and the toki-pona-sentences generator (\"10 more\" sentences for a lesson, in the vocabulary reached).",
  contributions: [
    FlashcardsServer.FieldDerive(sitelenSitelenDerive),
    FlashcardsServer.Generator(tokiPonaSentences),
  ],
} satisfies MachinePluginDefinition;
