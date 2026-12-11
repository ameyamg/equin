import type { Preset } from "@plugins/apps/plugins/flashcards/plugins/presets/core";
import {
  closeChecked,
  type CheckNode,
} from "@plugins/primitives/plugins/tree/core";

/**
 * A preset's sections as a pick of the deck's tree today: closed over it
 * (`closeChecked`), so a section deleted since the save is dropped and one
 * added under a section saved whole is in.
 */
export function presetPick(
  nodes: readonly CheckNode[],
  preset: Preset,
): Set<string> {
  return closeChecked(nodes, preset.nodeIds);
}

/**
 * The preset the selection is, exactly — the first one whose sections,
 * closed over the tree, are the (closed) pick — or null. A preset with no
 * section left in the deck is no selection.
 */
export function presetOf(
  nodes: readonly CheckNode[],
  presets: readonly Preset[],
  picked: ReadonlySet<string>,
): Preset | null {
  if (picked.size === 0) return null;
  for (const preset of presets) {
    const pick = presetPick(nodes, preset);
    if (pick.size !== picked.size) continue;
    let same = true;
    for (const id of pick) if (!picked.has(id)) same = false;
    if (same) return preset;
  }
  return null;
}
