import { deckIdKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { db } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import {
  deletePresetEndpoint,
  presetIdKind,
  savePresetEndpoint,
} from "../../core";
import { deletePreset, savePreset } from "./presets";

export const handleSavePreset = implement(
  savePresetEndpoint,
  ({ params, body }) => savePreset(db, deckIdKind.parse(params.deckId), body),
);

export const handleDeletePreset = implement(
  deletePresetEndpoint,
  ({ params }) => deletePreset(db, presetIdKind.parse(params.presetId)),
);
