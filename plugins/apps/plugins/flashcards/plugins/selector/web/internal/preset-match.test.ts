import { describe, expect, test } from "bun:test";
import type { Preset } from "@plugins/apps/plugins/flashcards/plugins/presets/core";
import { closeChecked } from "@plugins/primitives/plugins/tree/core";
import { presetOf, presetPick } from "./preset-match";

// w: w1 w2; l: l1
const nodes = [
  { id: "w", parentId: null },
  { id: "w1", parentId: "w" },
  { id: "w2", parentId: "w" },
  { id: "l", parentId: null },
  { id: "l1", parentId: "l" },
];
const preset = (name: string, nodeIds: string[]) =>
  ({ id: `fcpreset-${name}`, name, nodeIds, known: 0, total: 0 }) as Preset;

describe("the preset a selection is", () => {
  const words = preset("words", ["w", "w1", "w2"]);
  const first = preset("first", ["w1"]);

  test("the pick that equals a preset's sections", () => {
    expect(presetOf(nodes, [first, words], closeChecked(nodes, ["w1"]))).toBe(
      first,
    );
    expect(presetOf(nodes, [first, words], closeChecked(nodes, ["w"]))).toBe(
      words,
    );
  });

  test("a pick that differs by one section is none", () => {
    expect(
      presetOf(nodes, [first, words], closeChecked(nodes, ["w1", "l1"])),
    ).toBeNull();
  });

  test("nothing picked is no preset, even one whose sections are all gone", () => {
    expect(presetOf(nodes, [preset("gone", ["zz"])], new Set())).toBeNull();
  });

  test("a section deleted since the save is dropped from the preset", () => {
    const saved = preset("saved", ["w1", "deleted"]);
    expect([...presetPick(nodes, saved)]).toEqual(["w1"]);
    expect(presetOf(nodes, [saved], closeChecked(nodes, ["w1"]))).toBe(saved);
  });
});
