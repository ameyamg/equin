import { describe, expect, test } from "bun:test";
import {
  formatDecisionToolAnswer,
  readDecisionToolAnswer,
} from "./tool-answer";

describe("decision tool answer", () => {
  test("every answer reads back as written", () => {
    for (const a of [
      { kind: "opened", label: "D4", id: "dec-1-a" },
      {
        kind: "updated",
        label: "D3",
        id: "dec-1-a",
        state: "closed",
        done: ["closed", "answered the user's note by closing"],
      },
      { kind: "updated", label: "D17a", id: "dec-1-a", state: "fyi", done: [] },
      {
        kind: "refused",
        reason: "closed-edit",
        message: "D3 is closed.\nmore",
      },
    ] as const)
      expect(readDecisionToolAnswer(formatDecisionToolAnswer(a))).toEqual(a);
  });

  test("an unknown text stays text", () => {
    expect(readDecisionToolAnswer("Conversation x has no task.")).toEqual({
      kind: "text",
      text: "Conversation x has no task.",
    });
  });
});
