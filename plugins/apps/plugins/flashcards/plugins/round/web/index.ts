import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { roundPane } from "./panes";

export { roundPane } from "./panes";
export { useStartRound } from "./internal/use-start-round";

export default {
  description:
    "The Flashcards round (/flashcards/round/<roundId>), chromeless and full-surface: the study screen — close, one progress segment per card (right first try, or cleared after a miss), the settings button; a bare card revealed by a click or Space; Wrong / Right / Not soon, each saying what it will do (the scheduler's own rule); keys 1 / ←, 2 / → / Space, 3 / ↑, S or , for settings, Esc, none shown — a missed card coming back a few cards later until answered right, the queue replayed from the stored answers so a reload resumes; the side pane (one content at a time, settings for now: the deck's selector as on home and the cards per round); and the finish screen — cards done, the ones that took more than one try, Continue with a free-form count and New cards / Mix / Rehearse (the last one marked, Enter starts it), misses first, Home. useStartRound starts a round and opens it (home's Play, Continue).",
  contributions: [Pane.Register({ pane: roundPane })],
  slots: { "flashcards-round": roundPane },
} satisfies PluginDefinition;
