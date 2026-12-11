import { describe, expect, test } from "bun:test";
import { inlineRuns, replyText } from "./reply";

describe("inlineRuns", () => {
  test("splits bold and italic runs", () => {
    expect(inlineRuns("Pick **L1** when *few* matter")).toEqual([
      { text: "Pick ", mark: "plain" },
      { text: "L1", mark: "bold" },
      { text: " when ", mark: "plain" },
      { text: "few", mark: "italic" },
      { text: " matter", mark: "plain" },
    ]);
  });
  test("an unclosed mark stays plain", () => {
    expect(inlineRuns("a * b")).toEqual([{ text: "a * b", mark: "plain" }]);
  });
  test("no marks", () => {
    expect(inlineRuns("plain")).toEqual([{ text: "plain", mark: "plain" }]);
  });
});

describe("replyText", () => {
  test("flattens every block", () => {
    expect(
      replyText({
        blocks: [
          { type: "paragraph", text: "Three:" },
          {
            type: "lines",
            lines: [{ text: "telo li pona", gloss: "The water is good." }],
          },
          { type: "bullets", items: ["one", "two"] },
        ],
      }),
    ).toBe("Three:\n\ntelo li pona — The water is good.\n\n- one\n- two");
  });
});
