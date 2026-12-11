import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { DeckSelector, RoundSizeStepper } from "./components/deck-selector";
export { presetOf } from "./internal/preset-match";
export {
  useDeckDetail,
  useDecks,
  type DeckRow,
  type NodeRow,
  type PlacementRow,
} from "./internal/deck-reads";

export default {
  description:
    "What a Flashcards round asks, picked on a deck — one control for home's deck card and the round's settings pane: DeckSelector (the section tree as tri-state boxes, each section with its card count and known bar, any of them at once; then the kind's Show / Recall faces as chips, every press a direction; above the tree the deck's presets as chips — a selection saved under a name with its known share, pressed to pick it again, the one the selection is filled, and Save as preset for a selection that is none) and RoundSizeStepper (cards per round), each choice saved on the deck as it is made; and the deck reads both screens share (useDecks, useDeckDetail: a deck's sections, placements, progress and presets, live; presetOf: the preset a selection is).",
} satisfies PluginDefinition;
