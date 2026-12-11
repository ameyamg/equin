import { describe, expect, test } from "bun:test";
import {
  isWordCard,
  unknownWords,
  vocabularyOf,
  wordsOfText,
} from "./vocabulary";

const deck = [
  "jan",
  "moku",
  "li",
  "o",
  "kama",
  "pona.",
  "jan Lisa o, kama!",
  "mi moku.",
];

describe("toki pona vocabulary", () => {
  test("a word card is one lowercase word", () => {
    expect(isWordCard("moku")).toBe(true);
    expect(isWordCard("pona.")).toBe(true);
    expect(isWordCard("mi moku.")).toBe(false);
    expect(isWordCard("Lisa")).toBe(false);
  });

  test("the words of a text drop punctuation", () => {
    expect(wordsOfText("jan Lisa o, kama!")).toEqual([
      "jan",
      "Lisa",
      "o",
      "kama",
    ]);
  });

  test("the deck's words and its own names pass", () => {
    const v = vocabularyOf(deck);
    expect(unknownWords("jan Lisa li moku.", v)).toEqual([]);
    expect(unknownWords("jan pona o, kama!", v)).toEqual([]);
  });

  test("a word with no word card is refused, even one a sentence holds", () => {
    // `mi` is only in the sentence "mi moku.", not a word card.
    const v = vocabularyOf(deck);
    expect(unknownWords("mi moku.", v)).toEqual(["mi"]);
    expect(unknownWords("soweli li moku e kili.", v)).toEqual([
      "soweli",
      "e",
      "kili",
    ]);
  });

  test("a name the deck never used is refused", () => {
    expect(unknownWords("jan Pije li kama.", vocabularyOf(deck))).toEqual([
      "Pije",
    ]);
  });
});
