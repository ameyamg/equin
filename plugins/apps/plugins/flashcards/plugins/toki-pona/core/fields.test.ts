import { describe, expect, test } from "bun:test";
import {
  compileDeck,
  type FieldType,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { GENERIC_FIELD_TYPES } from "@plugins/apps/plugins/flashcards/plugins/field-types/core";
import {
  sitelenPonaType,
  sitelenSitelenType,
  TOKI_PONA_DECK,
  tokiPonaTextType,
} from "./fields";

const types: FieldType[] = [
  ...GENERIC_FIELD_TYPES,
  tokiPonaTextType,
  sitelenPonaType,
  sitelenSitelenType,
];
const tokiDeck = compileDeck(TOKI_PONA_DECK, (id) =>
  types.find((t) => t.id === id),
);

describe("toki pona cards", () => {
  test("a word, a phrase and a sentence, normalized", () => {
    for (const word of [
      "loje",
      "loje  laso ",
      "mi moku e kili.",
      "jan Pona li pona!",
      "tenpo ni, la mi lape.",
    ]) {
      const r = tokiDeck.checkCard({ word, english: ["x"] });
      expect(r.ok).toBe(true);
    }
    const r = tokiDeck.checkCard({
      word: " loje  laso ",
      english: [" purple  (reddish blue) "],
    });
    expect(r).toEqual({
      ok: true,
      payload: { english: ["purple (reddish blue)"], word: "loje laso" },
    });
  });

  test("several meanings, shown together", () => {
    const r = tokiDeck.checkCard({
      word: "wile",
      english: ["to want", "to need", "to have to", "desire"],
    });
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(tokiDeck.summary(r.payload)).toBe(
        "wile — to want; to need; to have to; desire",
      );
  });

  test("refuses what is not toki pona text, empty or repeated meanings, and computed fields", () => {
    for (const bad of [
      { word: "", english: ["x"] },
      { word: "loje2", english: ["x"] },
      { word: "LOJE", english: ["x"] },
      { word: "loje", english: [] },
      { word: "loje", english: ["red", "red"] },
      { word: "loje", english: "red" },
      { word: "loje" },
      { word: "loje", english: ["red"], "sitelen-pona": "loje" },
      { toki: "loje", meanings: ["red"] },
    ])
      expect(tokiDeck.checkCard(bad).ok).toBe(false);
  });

  test("identity ignores the closing mark and commas, keeps a proper name's capital", () => {
    const id = (word: string) => {
      const r = tokiDeck.checkCard({ word, english: ["x"] });
      if (!r.ok) throw new Error(r.problems.join());
      return tokiDeck.identity(r.payload);
    };
    expect(id("mi moku.")).toBe(id("mi moku"));
    expect(id("tenpo ni, la mi lape.")).toBe(id("tenpo ni la mi lape"));
    expect(id("jan Pona")).not.toBe(id("jan pona"));
  });

  test("sitelen sitelen is filled only once derived; sitelen pona whenever the word is", () => {
    const payload = { word: "loje", english: ["red"] };
    expect([...tokiDeck.fills(payload, null)].sort()).toEqual([
      "english",
      "sitelen-pona",
      "word",
    ]);
    expect(
      tokiDeck
        .fills(payload, { "sitelen-sitelen": "<svg/>" })
        .has("sitelen-sitelen"),
    ).toBe(true);
  });

  test("the ask thread names the card by its word and suggests by its kind", () => {
    const p = { word: "loje", english: ["red", "reddish"] };
    expect(tokiDeck.ask.name(p)).toBe("loje");
    expect(tokiDeck.ask.line(p)).toBe("red; reddish");
    expect(tokiDeck.ask.suggestions(p)[0]).toBe("Use it in a sentence");
    expect(tokiDeck.ask.card(p)).toBe("English: red; reddish\nword: loje");
  });
});
