import { describe, expect, test } from "bun:test";
import { heardCount, sentenceOfWord, wordKeys } from "./heard-words";

const drawn = (text: string) => wordKeys(text).map((key) => ({ key }));

describe("heardCount", () => {
  test("nothing heard is nothing drawn as heard", () => {
    expect(heardCount(drawn("The build passed."), [])).toBe(0);
  });

  test("the heard words, in order, up to the last one matched", () => {
    const text = drawn("I checked the build. It passed, then I pushed it.");
    expect(heardCount(text, wordKeys("I checked the build."))).toBe(4);
    expect(heardCount(text, wordKeys("I checked the build. It passed,"))).toBe(
      6,
    );
  });

  test("words the voice skipped (code, a table) are stepped over", () => {
    const text = drawn(
      "Run this: const x = 1 | a | b | and then it works. Done.",
    );
    // speakableSentences left the code and the table out.
    expect(heardCount(text, wordKeys("Run this: and then it works."))).toBe(
      wordKeys("Run this: const x = 1 | a | b | and then it works").length,
    );
  });

  test("a heard word the drawing lacks is passed over", () => {
    const text = drawn("Should I implement it?");
    expect(heardCount(text, wordKeys("Should I go implement it?"))).toBe(4);
  });

  test("case and curly apostrophes do not matter", () => {
    expect(heardCount(drawn("It’s DONE"), wordKeys("it's done"))).toBe(2);
  });
});

describe("sentenceOfWord", () => {
  const text = drawn(
    "I checked the build. It failed on the type check: const x = 1. Fixed now.",
  );
  const sentences = [
    "I checked the build.",
    "It failed on the type check:",
    "Fixed now.",
  ];

  test("a word maps to the sentence it is said in", () => {
    expect(sentenceOfWord(text, sentences, 0)).toBe(0);
    expect(sentenceOfWord(text, sentences, 3)).toBe(0);
    expect(sentenceOfWord(text, sentences, 4)).toBe(1);
  });

  test("a word the voice skips belongs to the next sentence said", () => {
    // "const", "x", "1": code the voice leaves out.
    const constAt = wordKeys(
      "I checked the build. It failed on the type check:",
    ).length;
    expect(sentenceOfWord(text, sentences, constAt)).toBe(2);
  });

  test("a word past the last sentence is in none", () => {
    expect(sentenceOfWord(text, sentences.slice(0, 2), text.length - 1)).toBe(
      null,
    );
  });
});
