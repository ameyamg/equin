import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import {
  deletePresetEndpoint,
  presetIdKind,
  savePresetEndpoint,
} from "../core";
import { handleDeletePreset, handleSavePreset } from "./internal/handlers";
import { presetsServed } from "./internal/resources";

export { _flashcardsPresets } from "./internal/tables";

export default {
  description:
    "Flashcards presets, the record: flashcards_presets (a deck's selection of sections saved under a name — one preset per name per deck, at most PRESETS_PER_DECK_MAX a deck), served live as flashcards.presets per deck with each preset's cards and how many are known in the deck's current direction; PUT /api/flashcards/decks/:deckId/presets saves the sections sent under a name (a name the deck has replaces that preset's sections) and DELETE /api/flashcards/presets/:presetId deletes one. Applying a preset is the deck settings endpoint's (decks): it only picks sections.",
  httpRoutes: {
    [savePresetEndpoint.route]: handleSavePreset,
    [deletePresetEndpoint.route]: handleDeletePreset,
  },
  contributions: [
    IdKinds.Kind({ kind: presetIdKind }),
    ...presetsServed.declare,
  ],
} satisfies ServerPluginDefinition;
