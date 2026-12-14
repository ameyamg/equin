import { describe, expect, test } from "bun:test";
import { compileDeck } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { GENERIC_FIELD_TYPES } from "@plugins/apps/plugins/flashcards/plugins/field-types/core";
import { QA_DECK } from "./deck";

const qaDeck = compileDeck(QA_DECK, (id) =>
  GENERIC_FIELD_TYPES.find((t) => t.id === id),
);

describe("the question & answer deck", () => {
  test("a card with every field passes, normalized", () => {
    const checked = qaDeck.checkCard({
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
      expect(qaDeck.identity(checked.payload)).toBe("ml/svd");
    }
  });

  test("without a key, the question is the identity", () => {
    const checked = qaDeck.checkCard({ question: "Q?", answer: "A" });
    expect(checked.ok && qaDeck.identity(checked.payload)).toBe("Q?");
  });

  test("bad marks, a one-bullet list, a scripted figure and an unknown field are refused, by field", () => {
    const checked = qaDeck.checkCard({
      question: "Q?",
      answer: ["only <i>one</i>"],
      figure: { svg: `<svg onload="x()"></svg>`, alt: "x" },
      side: "question",
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.problems.some((p) => p.startsWith("answer"))).toBe(true);
      expect(checked.problems.some((p) => p.startsWith("figure: svg"))).toBe(
        true,
      );
      expect(
        checked.problems.some((p) => p.startsWith("no field `side`")),
      ).toBe(true);
    }
  });

  test("a figure that is the question is its own field, drawn above the question", () => {
    const checked = qaDeck.checkCard({
      question: "Whose flag?",
      answer: "France",
      "question-figure": {
        svg: `<svg><rect width="3" height="2"/></svg>`,
        alt: "a flag",
      },
    });
    expect(checked.ok).toBe(true);
  });
});
