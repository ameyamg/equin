import { describe, expect, test } from "bun:test";
import { qaKind } from "./kind";

describe("qaKind", () => {
  test("a card with every field passes, normalized", () => {
    const checked = qaKind.checkPayload({
      key: "ml/svd",
      question: "  What is   the SVD? ",
      answer: ["<b>A = UΣVᵀ</b>", "always exists"],
      figure: { svg: `<svg><circle r="2"/></svg>`, alt: "an ellipse" },
      explanation: "Rotate, scale, rotate.",
      details: "Dense notes.",
      term: "svd",
      related: ["pca"],
      difficulty: 1,
      tags: ["linear-algebra"],
    });
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.payload["question"]).toBe("What is the SVD?");
      expect(qaKind.identity(checked.payload)).toBe("ml/svd");
    }
  });

  test("without a key, the question is the identity", () => {
    const checked = qaKind.checkPayload({ question: "Q?", answer: "A" });
    expect(checked.ok && qaKind.identity(checked.payload)).toBe("Q?");
  });

  test("bad marks, a one-bullet list and a scripted figure are refused, by path", () => {
    const checked = qaKind.checkPayload({
      question: "Q?",
      answer: ["only <i>one</i>"],
      figure: { svg: `<svg onload="x()"></svg>`, alt: "x" },
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.problems.some((p) => p.startsWith("answer"))).toBe(true);
      expect(checked.problems.some((p) => p.startsWith("figure.svg"))).toBe(
        true,
      );
    }
  });
});
