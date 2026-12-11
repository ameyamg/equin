import { describe, expect, test } from "bun:test";
import { checkStates, closeChecked, toggleChecked } from "./check-state";

// w: w1 w2 w3; l: l1 l2
const nodes = [
  { id: "w", parentId: null },
  { id: "w1", parentId: "w" },
  { id: "w2", parentId: "w" },
  { id: "w3", parentId: "w" },
  { id: "l", parentId: null },
  { id: "l1", parentId: "l" },
  { id: "l2", parentId: "l" },
];

const sorted = (s: Set<string>) => [...s].sort();

describe("tri-state tree checks", () => {
  test("a picked parent picks its subtree", () => {
    expect(sorted(closeChecked(nodes, ["w"]))).toEqual(["w", "w1", "w2", "w3"]);
  });

  test("every child picked picks the parent", () => {
    expect(sorted(closeChecked(nodes, ["l1", "l2"]))).toEqual([
      "l",
      "l1",
      "l2",
    ]);
  });

  test("unknown ids are dropped", () => {
    expect(sorted(closeChecked(nodes, ["nope", "w1"]))).toEqual(["w1"]);
  });

  test("states: on, some, off", () => {
    const s = checkStates(nodes, closeChecked(nodes, ["w1", "l1", "l2"]));
    expect(s.get("w")).toBe("some");
    expect(s.get("w1")).toBe("on");
    expect(s.get("w2")).toBe("off");
    expect(s.get("l")).toBe("on");
  });

  test("ticking the last child ticks the parent", () => {
    const next = toggleChecked(nodes, new Set(["w1", "w2"]), "w3");
    expect(next.has("w")).toBe(true);
  });

  test("unticking a child unticks its ancestors only", () => {
    const next = toggleChecked(nodes, closeChecked(nodes, ["w"]), "w2");
    expect(sorted(next)).toEqual(["w1", "w3"]);
  });

  test("a partly ticked parent ticks all; a ticked one unticks all", () => {
    const all = toggleChecked(nodes, new Set(["w1"]), "w");
    expect(sorted(all)).toEqual(["w", "w1", "w2", "w3"]);
    expect(sorted(toggleChecked(nodes, all, "w"))).toEqual([]);
  });
});
