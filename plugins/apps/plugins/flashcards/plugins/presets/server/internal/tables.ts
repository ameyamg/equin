import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { deckIdKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { _flashcardsDecks } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { parsedJson } from "@plugins/database/plugins/sql-column/server";
import { idColumn, idRef } from "@plugins/ids/server";
import { PresetNodeIdsSchema, presetIdKind } from "../../core";

// A deck's saved selections. Written only when a person saves or deletes
// one, and bounded per deck (PRESETS_PER_DECK_MAX, checked on save); a deck's
// deletion takes its presets with it. Nothing can rebuild a preset, so the
// table is kept in forks, backups and the change feed (the feed pushes
// flashcards.presets).

/**
 * One preset: `nodeIds` are the sections as picked. No FK to them (a JSON
 * list): a section deleted later stays listed and is dropped where the list
 * is read against the deck's tree.
 */
export const _flashcardsPresets = pgTable(
  "flashcards_presets",
  {
    id: idColumn(presetIdKind),
    deckId: idRef(deckIdKind, "deck_id", () => _flashcardsDecks.id, {
      onDelete: "cascade",
    }).notNull(),
    name: text("name").notNull(),
    nodeIds: parsedJson("node_ids", PresetNodeIdsSchema).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // A name is one preset of its deck: saving it again replaces its sections.
  (t) => [uniqueIndex("flashcards_presets_deck_name_idx").on(t.deckId, t.name)],
);
