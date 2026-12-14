import { describe, expect, test } from "bun:test";
import { splitMath } from "./math";

describe("splitMath", () => {
  test("inline and display formulas are split from the words", () => {
    expect(splitMath(String.raw`gives \(4d^2\), then \[ 2d^2 \]`)).toEqual({
      ok: true,
      segments: [
        { kind: "text", text: "gives " },
        { kind: "math", tex: "4d^2", display: false },
        { kind: "text", text: ", then " },
        { kind: "math", tex: "2d^2", display: true },
      ],
    });
  });

  test("a dollar is money, not a formula", () => {
    expect(splitMath("bets $1 until $100")).toEqual({
      ok: true,
      segments: [{ kind: "text", text: "bets $1 until $100" }],
    });
  });

  test("TeX inside a formula is kept as written", () => {
    const split = splitMath(String.raw`\(a < b \land \frac{1}{2}\)`);
    expect(split.ok && split.segments).toEqual([
      {
        kind: "math",
        tex: String.raw`a < b \land \frac{1}{2}`,
        display: false,
      },
    ]);
  });

  test("unpaired, mismatched, nested and empty formulas are refused", () => {
    for (const bad of [
      String.raw`x \(a`,
      String.raw`x a\)`,
      String.raw`\(a\]`,
      String.raw`\(a \[b\] c\)`,
      String.raw`\( \)`,
    ])
      expect(splitMath(bad).ok).toBe(false);
  });
});
