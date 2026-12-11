import type { ReactElement, ReactNode } from "react";
import {
  directionProblem,
  ROUND_SIZE_MAX,
  updateDeckSettingsEndpoint,
  type DeckId,
  type NodeId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useCardKindParts } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import type { DeckProgress } from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { NumberStepper } from "@plugins/primitives/plugins/css/plugins/number-stepper/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { DeckRow, NodeRow } from "../internal/deck-reads";
import { FacePicker } from "./face-picker";
import type { GenerationRow } from "@plugins/apps/plugins/flashcards/plugins/generate/web";
import type { Preset } from "@plugins/apps/plugins/flashcards/plugins/presets/core";
import { PresetBar } from "./preset-bar";
import { SectionPicker } from "./section-picker";
import "./deck-selector.css";

/** What a choice on the deck saves (the rest is kept). */
interface SettingsBody {
  pickedNodeIds?: NodeId[];
  showFaces?: string[];
  recallFaces?: string[];
  roundSize?: number;
}

/** Saves part of what the user chose on a deck (the rest is kept). */
function useDeckSettingsSave(deckId: DeckId) {
  const settings = useEndpointMutation(updateDeckSettingsEndpoint);
  return (body: SettingsBody) =>
    settings.mutateAsync({ params: { deckId }, body });
}

/**
 * What a round of the deck asks (the prototype's `selector()`): the section
 * deck's presets (saved selections) as chips, the section tree as tri-state
 * boxes with each section's known bar, then — for a kind
 * that draws its faces as chips — the faces shown and recalled. The one
 * control for it, on a deck card at home and in the round's settings pane;
 * every choice is saved on the deck as it is made.
 */
export function DeckSelector({
  deck,
  nodes,
  picked,
  progress,
  generations,
  presets,
  examples = true,
}: {
  deck: DeckRow;
  nodes: readonly NodeRow[];
  /** The deck's picked sections, closed over the tree (`closeChecked`). */
  picked: ReadonlySet<string>;
  progress: DeckProgress;
  /** Each lesson's last "10 more" (its chip on the lesson's row). */
  generations: readonly GenerationRow[];
  /** The deck's saved selections (the chips above the tree). */
  presets: readonly Preset[];
  /** Draw each section's example after its title (home does; the narrow settings pane does not). */
  examples?: boolean;
}): ReactElement {
  const save = useDeckSettingsSave(deck.id);
  return (
    <>
      <PresetBar
        deckId={deck.id}
        nodes={nodes}
        picked={picked}
        presets={presets}
        onPick={(next) => void save({ pickedNodeIds: [...next] as NodeId[] })}
      />
      <SectionPicker
        kind={deck.kind}
        nodes={nodes}
        picked={picked}
        progress={progress}
        generations={generations}
        examples={examples}
        onPick={(next) => void save({ pickedNodeIds: [...next] as NodeId[] })}
      />
      <DeckFaces deck={deck} onSave={save} />
    </>
  );
}

/** The Show / Recall pickers, for a kind that draws its faces as chips. */
function DeckFaces({
  deck,
  onSave,
}: {
  deck: DeckRow;
  onSave: (body: SettingsBody) => Promise<unknown>;
}): ReactNode {
  const parts = useCardKindParts(deck.kind);
  if (parts?.FaceChip === undefined) return null;
  return (
    <FacePicker
      faces={parts.kind.faces}
      Chip={parts.FaceChip}
      show={deck.showFaces}
      recall={deck.recallFaces}
      onChange={(next) => {
        const problem = directionProblem(next);
        if (problem !== null)
          throw new Error(`face picker made no direction: ${problem}`);
        void onSave({
          showFaces: [...next.show],
          recallFaces: [...next.recall],
        });
      }}
    />
  );
}

/** The round size's step (the prototype's − / +). */
const SIZE_STEP = 5;

/**
 * How many cards a round of the deck asks (the prototype's `.count`): − / +
 * by five, or any number typed. Saved on the deck as it changes — home's
 * Play, the settings pane and the finish screen's Continue read the same.
 */
export function RoundSizeStepper({
  deck,
  className,
}: {
  deck: DeckRow;
  className?: string;
}): ReactElement {
  const save = useDeckSettingsSave(deck.id);
  return (
    <NumberStepper
      className={cn("fc-size", className)}
      value={deck.roundSize}
      min={1}
      max={ROUND_SIZE_MAX}
      step={SIZE_STEP}
      label="Cards per round"
      onChange={(roundSize) => void save({ roundSize })}
    />
  );
}
