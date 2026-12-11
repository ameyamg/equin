import { describe, expect, test } from "bun:test";
import type { MeterRow } from "./live";
import { meterState, meterStatus } from "./live";
import { manual, quota } from "./meters";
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
      label: "Emails today",
      unit: "emails",
      limit: 100,
      period: day("UTC"),
      onLimit: "block",
    }),
    counted,
    manual: null,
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
    if (s.kind !== "reading") throw new Error("expected a reading");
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
    expect(s).toMatchObject({ reading: { used: 0 }, at: null });
  });

  test("never counted reads zero", () => {
    expect(meterState(row(null), now)).toMatchObject({ reading: { used: 0 } });
  });
});

describe("manual meters", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const manualRow = (m: MeterRow["manual"]): MeterRow =>
    ({
      ...row(null),
      id: "google.ai-pro",
      kind: "plan",
      source: "manual",
      meter: manual({ kind: "plan", label: "AI Pro", why: "No API." }),
      counted: null,
      manual: m,
    }) as MeterRow;

  test("nothing typed yet is unknown, never zero — and needs the user", () => {
    const s = meterState(manualRow(null), now);
    expect(s).toEqual({ kind: "never-entered" });
    expect(meterStatus(s)).toBe("missing");
  });

  test("the newest entry is the reading", () => {
    const reading = {
      kind: "plan" as const,
      price: { micros: 21_990_000, currency: "EUR" as const },
      per: "month" as const,
      renewsAt: null,
      extra: null,
    };
    const s = meterState(
      manualRow({ reading, enteredAt: "2026-12-10T08:00:00.000Z" }),
      now,
    );
    expect(s).toEqual({
      kind: "reading",
      reading,
      at: "2026-12-10T08:00:00.000Z",
    });
    expect(meterStatus(s)).toBe("ok");
  });
});

describe("pace", () => {
  test("a counted quota on pace past its limit warns before it gets there", () => {
    // Half the day gone, 60 of 100 used: on pace for 120.
    const s = meterState(
      row({
        periodKey: "2026-12-11",
        units: 60,
        updatedAt: "2026-12-11T11:00:00.000Z",
      }),
      new Date("2026-12-11T12:00:00Z"),
    );
    expect(s).toMatchObject({ reading: { used: 60, forecastAtReset: 120 } });
    expect(meterStatus(s)).toBe("warn");
  });

  test("too early in the period, there is no pace", () => {
    const s = meterState(
      row({
        periodKey: "2026-12-11",
        units: 5,
        updatedAt: "2026-12-11T00:10:00.000Z",
      }),
      new Date("2026-12-11T00:30:00Z"),
    );
    expect(s).toMatchObject({ reading: { forecastAtReset: null } });
  });
});
