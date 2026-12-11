import { describe, expect, test } from "bun:test";
import {
  day,
  month,
  NO_PERIOD,
  periodKey,
  periodResetsAt,
  periodStartsAt,
} from "./period";

describe("periodKey / periodResetsAt", () => {
  test("a UTC month and day", () => {
    const now = new Date("2026-12-31T23:30:00Z");
    expect(periodKey(month("UTC"), now)).toBe("2026-12");
    expect(periodKey(day("UTC"), now)).toBe("2026-12-31");
    expect(periodResetsAt(month("UTC"), "2026-12")?.toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(periodResetsAt(day("UTC"), "2026-12-31")?.toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });

  test("a zone's period follows its own wall clock", () => {
    // 05:00 UTC on Jan 1 is still Dec 31 in Los Angeles.
    const now = new Date("2027-01-01T05:00:00Z");
    const pt = "America/Los_Angeles";
    expect(periodKey(month(pt), now)).toBe("2026-12");
    expect(periodKey(day(pt), now)).toBe("2026-12-31");
    expect(periodResetsAt(day(pt), "2026-12-31")?.toISOString()).toBe(
      "2027-01-01T08:00:00.000Z",
    );
  });

  test("no period: one key, never resets", () => {
    expect(periodKey(NO_PERIOD, new Date())).toBe("all");
    expect(periodResetsAt(NO_PERIOD, "all")).toBeNull();
  });

  test("a key of the wrong form throws", () => {
    expect(() => periodResetsAt(month("UTC"), "2026-12-01")).toThrow();
    expect(() => periodResetsAt(day("UTC"), "2026-12")).toThrow();
  });
});

describe("periodStartsAt", () => {
  test("a month starts on its first day in its zone", () => {
    expect(
      periodStartsAt(month("America/Los_Angeles"), "2026-12")?.toISOString(),
    ).toBe("2026-12-01T08:00:00.000Z");
  });
  test("a day starts at its midnight", () => {
    expect(periodStartsAt(day("UTC"), "2026-12-11")?.toISOString()).toBe(
      "2026-12-11T00:00:00.000Z",
    );
  });
});
