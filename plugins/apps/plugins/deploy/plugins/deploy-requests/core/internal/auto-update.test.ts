import { describe, expect, test } from "bun:test";
import { isKnownZone, localDay, windowDue } from "./auto-update";

describe("windowDue", () => {
  const paris = {
    enabled: true,
    hour: 4,
    zone: "Europe/Paris",
    lastWindowDay: null,
  };

  test("due from the hour on the zone's own clock, across DST", () => {
    // Winter: Paris is UTC+1 — 03:30 UTC is 04:30 there, 02:30 UTC is 03:30.
    expect(windowDue(new Date("2026-01-15T03:30:00Z"), paris)).toEqual({
      due: true,
      day: "2026-01-15",
    });
    expect(windowDue(new Date("2026-01-15T02:30:00Z"), paris).due).toBe(false);
    // Summer: UTC+2 — 02:30 UTC is 04:30 there.
    expect(windowDue(new Date("2026-07-15T02:30:00Z"), paris).due).toBe(true);
    expect(windowDue(new Date("2026-07-15T01:30:00Z"), paris).due).toBe(false);
  });

  test("a late tick still catches the day; a second tick does not repeat it", () => {
    const late = new Date("2026-01-15T09:00:00Z");
    expect(windowDue(late, paris).due).toBe(true);
    expect(windowDue(late, { ...paris, lastWindowDay: "2026-01-15" }).due).toBe(
      false,
    );
    // The next day is due again.
    expect(
      windowDue(new Date("2026-01-16T03:30:00Z"), {
        ...paris,
        lastWindowDay: "2026-01-15",
      }).due,
    ).toBe(true);
  });

  test("a window that is off is never due", () => {
    expect(
      windowDue(new Date("2026-01-15T03:30:00Z"), { ...paris, enabled: false })
        .due,
    ).toBe(false);
  });

  test("the local day is the zone's, not UTC's", () => {
    expect(localDay(new Date("2026-01-15T23:30:00Z"), "Europe/Paris")).toBe(
      "2026-01-16",
    );
  });

  test("knows real zones only", () => {
    expect(isKnownZone("Europe/Paris")).toBe(true);
    expect(isKnownZone("Mars/Olympus")).toBe(false);
  });
});
