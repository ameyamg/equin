import { describe, expect, test } from "bun:test";
import { heardUpTo, spokenPart } from "./heard";

describe("heardUpTo — what the agent is told was heard", () => {
  test("nothing cut: the end", () => {
    expect(heardUpTo(null)).toBe("the end");
  });
  test("cut before a word: nothing of it", () => {
    expect(heardUpTo({ heard: "  " })).toBe("nothing of it");
  });
  test("the last words heard, quoted; a long reply's start elided", () => {
    expect(heardUpTo({ heard: "They never reached my change." })).toBe(
      '"They never reached my change."',
    );
    const long = Array.from({ length: 20 }, (_, i) => `w${i}`).join(" ");
    expect(heardUpTo({ heard: long })).toBe(
      `"…${Array.from({ length: 12 }, (_, i) => `w${i + 8}`).join(" ")}"`,
    );
  });
});

describe("spokenPart", () => {
  test("the share of the sentence played", () => {
    const now = {
      text: "one two three four",
      playedMs: 500,
      durationMs: 1000,
      pace: 1.5,
    };
    expect(spokenPart(now)).toBe("one two");
  });
  test("a length not known yet is estimated at the sentence's pace", () => {
    // 18 characters × 65 ms = 1170 ms at pace 1, 780 ms at pace 1.5.
    const text = "one two three four";
    expect(spokenPart({ text, playedMs: 390, durationMs: null, pace: 1 })).toBe(
      "one",
    );
    expect(
      spokenPart({ text, playedMs: 390, durationMs: null, pace: 1.5 }),
    ).toBe("one two");
  });
});
