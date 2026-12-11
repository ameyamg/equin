import { describe, expect, test } from "bun:test";
import type { MeterRow } from "./live";
import { meterState } from "./live";
import { quota } from "./meters";
import { day } from "./period";

const row = (counted: MeterRow["counted"]): MeterRow =>
  ({
    id: "resend.emails-day",
    label: "resend · emails-day",
    service: "resend",
    provider: "resend",
    account: "team",
    kind: "quota",
    source: "counted",
    consoleUrl: "https://resend.com/settings/billing",
    meter: quota({
      unit: "emails",
      limit: 100,
      period: day("UTC"),
      onLimit: "block",
    }),
    counted,
  }) as MeterRow;

describe("meterState", () => {
  const now = new Date("2026-12-11T12:00:00Z");

  test("a count of the current period is the meter's use", () => {
    const s = meterState(
      row({
        periodKey: "2026-12-11",
        units: 42,
        updatedAt: "2026-12-11T11:00:00.000Z",
      }),
      now,
    );
    expect(s.reading).toMatchObject({ kind: "quota", used: 42, limit: 100 });
    expect(s.reading.kind === "quota" && s.reading.resetsAt).toBe(
      "2026-12-12T00:00:00.000Z",
    );
    expect(s.at).toBe("2026-12-11T11:00:00.000Z");
  });

  test("a count of an earlier period reads zero: the meter started over", () => {
    const s = meterState(
      row({
        periodKey: "2026-12-10",
        units: 99,
        updatedAt: "2026-12-10T23:00:00.000Z",
      }),
      now,
    );
    expect(s.reading).toMatchObject({ used: 0 });
    expect(s.at).toBeNull();
  });

  test("never counted reads zero", () => {
    expect(meterState(row(null), now).reading).toMatchObject({ used: 0 });
  });
});
