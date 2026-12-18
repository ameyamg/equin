import { describe, expect, test } from "bun:test";
import { serializeUiContext } from "@plugins/primitives/plugins/ui-context/core";
import { typedParts } from "./typed-parts";

describe("typedParts", () => {
  test("plain text is one part, trimmed", () => {
    expect(typedParts("  fix the scroll bug \n")).toEqual([
      "fix the scroll bug",
    ]);
  });
  test("empty text has none", () => {
    expect(typedParts("   ")).toEqual([]);
  });
});

test("a picked element's chip is not typed: its on-page text never counts", () => {
  const chip = serializeUiContext(
    { url: "u", element: "p — The agent wrote this sentence" },
    "picked",
  );
  expect(typedParts(`Make ${chip} bigger`)).toEqual(["Make", "bigger"]);
  expect(typedParts(chip)).toEqual([]);
});
