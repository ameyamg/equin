import { describe, expect, test } from "bun:test";
import { tokiPonaKind } from "./kind";

describe("toki pona payload", () => {
  test("a word, a phrase and a sentence, normalized", () => {
    for (const toki of [
      "loje",
      "loje  laso ",
      "mi moku e kili.",
      "jan Pona li pona!",
      "tenpo ni, la mi lape.",
    ]) {
      const r = tokiPonaKind.checkPayload({ toki, meanings: ["x"] });
      expect(r.ok).toBe(true);
    }
    const r = tokiPonaKind.checkPayload({
      toki: " loje  laso ",
      meanings: [" purple  (reddish blue) "],
    });
    expect(r).toEqual({
      ok: true,
      payload: { toki: "loje laso", meanings: ["purple (reddish blue)"] },
    });
  });

  test("several meanings, shown together", () => {
    const r = tokiPonaKind.checkPayload({
      toki: "wile",
      meanings: ["to want", "to need", "to have to", "desire"],
    });
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(tokiPonaKind.summary(r.payload)).toBe(
        "wile — to want; to need; to have to; desire",
      );
  });

  test("refuses what is not toki pona text, and empty or repeated meanings", () => {
    for (const bad of [
      { toki: "", meanings: ["x"] },
      { toki: "loje2", meanings: ["x"] },
      { toki: "LOJE", meanings: ["x"] },
      { toki: "loje", meanings: [] },
      { toki: "loje", meanings: ["red", "red"] },
      { toki: "loje", meanings: "red" },
      { toki: "loje" },
    ])
      expect(tokiPonaKind.checkPayload(bad).ok).toBe(false);
  });

  test("identity ignores the closing mark and commas, keeps a proper name's capital", () => {
    const id = (toki: string) => {
      const r = tokiPonaKind.checkPayload({ toki, meanings: ["x"] });
      if (!r.ok) throw new Error(r.problems.join());
      return tokiPonaKind.identity(r.payload);
    };
    expect(id("mi moku.")).toBe(id("mi moku"));
    expect(id("tenpo ni, la mi lape.")).toBe(id("tenpo ni la mi lape"));
    expect(id("jan Pona")).not.toBe(id("jan pona"));
  });
});
