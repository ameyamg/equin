import { describe, expect, test } from "bun:test";
import { questionSentences } from "./question-speech";

const opt = (label: string) => ({ label });

describe("questionSentences", () => {
  test("the question, then its options as one spoken choice", () => {
    expect(
      questionSentences([
        {
          question: "Should I push it now?",
          options: [opt("Push now"), opt("wait"), opt("drop it")],
          multiSelect: false,
        },
      ]),
    ).toEqual(["Should I push it now?", "Push now, wait, or drop it?"]);
  });

  test("two options, a multi-select, and several questions in order", () => {
    expect(
      questionSentences([
        {
          question: "Which branch?",
          options: [opt("main"), opt("dev")],
          multiSelect: false,
        },
        {
          question: "Which checks?",
          options: [opt("Lint"), opt("Types"), opt("Tests")],
          multiSelect: true,
        },
      ]),
    ).toEqual([
      "Which branch?",
      "Main or dev?",
      "Which checks?",
      "You can pick several: Lint, Types, and Tests.",
    ]);
  });
});
