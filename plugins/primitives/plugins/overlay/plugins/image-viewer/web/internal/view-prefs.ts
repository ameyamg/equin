import {
  legacyDraftKeys,
  readDraft,
  writeDraft,
} from "@plugins/primitives/plugins/kept-state/web";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { z } from "zod";
import { TILE_DEFAULT, clampTile } from "../../core";

/**
 * The viewer choices that outlive one open, on this device: whether the
 * thumbnail strip is docked, how large the grid's tiles are, and whether a
 * details panel (on viewers that offer one) is open. The layout (single /
 * grid) and the slideshow start fresh on every open.
 */
export interface ViewPrefs {
  readonly strip: boolean;
  readonly tile: number;
  readonly details: boolean;
}

/** A preference, not a draft: kept for a year of not opening the viewer. */
const prefsStore = defineStore({
  owner: "image-viewer.prefs",
  pageWide: {
    reason: "how this device likes the viewer shown, not any app's data",
  },
  label: "Image viewer preferences",
  area: "local",
  cap: "4 KB",
  ttl: 365 * 24 * 60 * 60 * 1000,
  whenFull: "refuse",
  // `details` came later: a value saved before it has none.
  schema: z.object({
    strip: z.boolean(),
    tile: z.number(),
    details: z.boolean().optional(),
  }),
  legacy: legacyDraftKeys("image-viewer:prefs"),
});

export function readViewPrefs(): ViewPrefs {
  const raw = readDraft(prefsStore);
  return {
    strip: raw?.strip ?? false,
    tile: raw === null ? TILE_DEFAULT : clampTile(raw.tile),
    // Open until the user closes it: a viewer that has details offers them.
    // (Only the docked panel reads this; over the image it starts closed.)
    details: raw?.details ?? true,
  };
}

export function writeViewPrefs(prefs: ViewPrefs): void {
  writeDraft(prefsStore, prefs);
}
