import { describe, expect, test } from "bun:test";
import { pressFace } from "./face-press";

describe("pressFace", () => {
  test("two faces: pressing the other side's face swaps the sides", () => {
    const current = { show: ["a"], recall: ["b"] };
    expect(pressFace(current, "show", "b")).toEqual({
      kind: "direction",
      direction: { show: ["b"], recall: ["a"] },
    });
    expect(pressFace(current, "recall", "a")).toEqual({
      kind: "direction",
      direction: { show: ["b"], recall: ["a"] },
    });
  });

  test("a side's last face is refused", () => {
    expect(pressFace({ show: ["a"], recall: ["b"] }, "show", "a")).toEqual({
      kind: "refused",
      why: "Show needs at least one face",
    });
  });

  test("a face moves across when the other side keeps one", () => {
    expect(pressFace({ show: ["a"], recall: ["b", "c"] }, "show", "c")).toEqual(
      {
        kind: "direction",
        direction: { show: ["a", "c"], recall: ["b"] },
      },
    );
  });

  test("an unused face is added", () => {
    expect(pressFace({ show: ["a"], recall: ["b"] }, "recall", "c")).toEqual({
      kind: "direction",
      direction: { show: ["a"], recall: ["b", "c"] },
    });
  });

  test("swapping keeps every face of both sides", () => {
    expect(pressFace({ show: ["a", "c"], recall: ["b"] }, "show", "b")).toEqual(
      {
        kind: "direction",
        direction: { show: ["b"], recall: ["a", "c"] },
      },
    );
  });
});
