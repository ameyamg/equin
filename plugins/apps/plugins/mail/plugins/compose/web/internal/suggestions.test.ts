import { describe, expect, test } from "bun:test";
import { mergeSuggestions } from "./suggestions";

const mail = (address: string, written: number) => ({
  address,
  name: null,
  written,
  threads: written + 1,
});
const contact = (address: string, saved: boolean) => ({
  address,
  name: "C",
  saved,
});

describe("mergeSuggestions", () => {
  test("written-to people, then contacts, then the rest of the mail; each once, the draft's left out", () => {
    const got = mergeSuggestions(
      [mail("news@x.test", 0), mail("ana@x.test", 2)],
      [
        contact("Ana@x.test", true),
        contact("bo@x.test", true),
        contact("cy@x.test", false),
      ],
      new Set(["cy@x.test"]),
    );
    expect(got.map((p) => p.address)).toEqual([
      "ana@x.test",
      "bo@x.test",
      "news@x.test",
    ]);
  });

  test("at most eight", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      contact(`p${i}@x.test`, true),
    );
    expect(mergeSuggestions([], many, new Set())).toHaveLength(8);
  });
});
