import { describe, expect, test } from "bun:test";
import { formatDuration, formatUsd, qualityWord } from "./format";

describe("formatUsd", () => {
  test("below 10 cents keeps a tenth of a cent", () => {
    expect(formatUsd(0.039)).toBe("$0.039");
    expect(formatUsd(0)).toBe("$0.000");
  });
  test("from 10 cents on, cents", () => {
    expect(formatUsd(0.1)).toBe("$0.10");
    expect(formatUsd(12.345)).toBe("$12.35");
  });
});

describe("formatDuration", () => {
  test("seconds under a minute", () => {
    expect(formatDuration(12_400)).toBe("12s");
  });
  test("minutes and padded seconds past one", () => {
    expect(formatDuration(64_000)).toBe("1m 04s");
  });
});

describe("qualityWord", () => {
  test("capitalised, null for none", () => {
    expect(qualityWord("medium")).toBe("Medium");
    expect(qualityWord(null)).toBeNull();
  });
});
