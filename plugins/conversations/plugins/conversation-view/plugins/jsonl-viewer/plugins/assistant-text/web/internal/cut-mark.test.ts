import { describe, expect, test } from "bun:test";
import { CUT_MARK, insertCutMark } from "./cut-mark";

const M = CUT_MARK;

describe("insertCutMark — where the transcript says 'heard to here'", () => {
  test("after the last word heard, with its punctuation", () => {
    expect(
      insertCutMark(
        "They never reached my change. Both files stop while loading.",
        "They never reached my change.",
      ),
    ).toBe(`They never reached my change.${M} Both files stop while loading.`);
  });

  test("mid-sentence, past closing markup", () => {
    expect(
      insertCutMark("Both **files stop** while loading.", "Both files stop"),
    ).toBe(`Both **files stop**${M} while loading.`);
  });

  test("never inside code the voice skipped", () => {
    const text = "Run `npm test now` and then wait.";
    // The voice said "Run and then": the code's words are not matched.
    expect(insertCutMark(text, "Run and then")).toBe(
      `Run \`npm test now\` and then${M} wait.`,
    );
  });

  test("nothing heard: before the first word", () => {
    expect(insertCutMark("Hello there.", "")).toBe(`${M}Hello there.`);
  });
});
