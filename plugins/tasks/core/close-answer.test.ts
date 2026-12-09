import { describe, expect, test } from "bun:test";
import { formatCloseTaskAnswer, readCloseTaskAnswer } from "./close-answer";

describe("close_task answer", () => {
  test("every answer reads back as written", () => {
    for (const a of [
      { kind: "closing", taskId: "task-1-a", conversationId: "conv-1-b" },
      { kind: "nothing-to-close", taskId: "task-1-a" },
      { kind: "refused", message: "task-1-a is not yours (x).\n\nmore" },
    ] as const)
      expect(readCloseTaskAnswer(formatCloseTaskAnswer(a))).toEqual(a);
  });

  test("a refusal written before the answer was typed still reads as one", () => {
    expect(readCloseTaskAnswer("Refused: no task task-1-a.")).toEqual({
      kind: "refused",
      message: "no task task-1-a.",
    });
    expect(
      readCloseTaskAnswer("Refused — nothing changed. conv-1: busy."),
    ).toEqual({ kind: "refused", message: "conv-1: busy." });
  });

  test("an unknown text stays text", () => {
    expect(readCloseTaskAnswer("hello")).toEqual({
      kind: "text",
      text: "hello",
    });
  });
});
