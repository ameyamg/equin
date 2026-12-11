import { describe, expect, test } from "bun:test";
import { unwrapEventTurn, wrapEventTurn } from "./event-envelope";
import {
  splitQuestionWithdrawn,
  withQuestionWithdrawnNote,
} from "./question-withdrawn";

describe("question-withdrawn note", () => {
  test("round-trips a message", () => {
    expect(
      splitQuestionWithdrawn(withQuestionWithdrawnNote("Explain simply")),
    ).toEqual({
      text: "Explain simply",
      note: expect.stringContaining("Your AskUserQuestion was withdrawn"),
    });
  });

  test("an event turn that withdrew a question is still one event", () => {
    const { text } = splitQuestionWithdrawn(
      withQuestionWithdrawnNote(wrapEventTurn("Message from the agent")),
    );
    expect(unwrapEventTurn(text)).toBe("Message from the agent");
  });

  test("a message without the note is unchanged", () => {
    expect(splitQuestionWithdrawn("hello")).toEqual({
      text: "hello",
      note: null,
    });
  });

  test("the tag mid-message is the user's own text", () => {
    const text = "see <question-withdrawn>x</question-withdrawn> and more";
    expect(splitQuestionWithdrawn(text)).toEqual({
      text,
      note: null,
    });
  });
});
