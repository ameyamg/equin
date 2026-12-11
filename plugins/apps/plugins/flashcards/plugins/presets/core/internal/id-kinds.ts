import { defineIdKind, type IdOf } from "@plugins/ids/core";

/** A preset (`flashcards_presets.id`): a deck's selection of sections, saved under a name. */
export const presetIdKind = defineIdKind({
  prefix: "fcpreset",
  label: "Deck preset",
});
export type PresetId = IdOf<typeof presetIdKind>;
