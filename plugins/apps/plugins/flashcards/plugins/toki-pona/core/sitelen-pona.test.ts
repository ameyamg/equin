import { describe, expect, test } from "bun:test";
import { compileDeck } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { textListType } from "@plugins/apps/plugins/flashcards/plugins/field-types/core";
import {
  sitelenPonaType,
  sitelenSitelenType,
  TOKI_PONA_DECK,
  tokiPonaTextType,
} from "./fields";
import { sitelenPonaText } from "./sitelen-pona";

const types = [
  textListType,
  tokiPonaTextType,
  sitelenPonaType,
  sitelenSitelenType,
];
const tokiDeck = compileDeck(TOKI_PONA_DECK, (id) =>
  types.find((t) => t.id === id),
);

describe("sitelen pona text", () => {
  test("a proper name is written in its name box, one glyph per letter", () => {
    expect(sitelenPonaText("ma Kanata")).toBe(
      "ma [kasi alasa nena alasa telo alasa]",
    );
    expect(sitelenPonaText("nimi mi li jan Lisa.")).toBe(
      "nimi mi li jan [lipu ijo sike alasa].",
    );
    expect(sitelenPonaText("sina toki ala toki e toki Inli?")).toBe(
      "sina toki ala toki e toki [ijo nena lipu ijo]?",
    );
  });

  test("commas are dropped, the other marks kept", () => {
    expect(sitelenPonaText("jan Lisa o, sina pona ala pona?")).toBe(
      "jan [lipu ijo sike alasa] o sina pona ala pona?",
    );
    expect(sitelenPonaText("mi lete, taso sina seli.")).toBe(
      "mi lete taso sina seli.",
    );
    expect(sitelenPonaText("o kama!")).toBe("o kama!");
    expect(sitelenPonaText("ni: a")).toBe("ni: a");
  });

  test("a name of letters Toki Pona does not have is refused by the card check", () => {
    for (const toki of ["jan Bob", "ma Kanada", "jan Lisa, jan Ti"])
      expect(tokiDeck.checkCard({ word: toki, english: ["x"] }).ok).toBe(
        toki === "jan Lisa, jan Ti",
      );
  });
});
