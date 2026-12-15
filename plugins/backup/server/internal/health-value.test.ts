import { describe, expect, test } from "bun:test";
import { parseCrontab } from "@plugins/infra/plugins/jobs/core";
import { backupRunDial, owedAfter } from "./health-value";

describe("owedAfter", () => {
  test("nightly: due at the next 03:00, stale at the one after", () => {
    const started = new Date(Date.UTC(2026, 10, 27, 3, 0, 5));
    expect(owedAfter(parseCrontab("0 3 * * *"), started)).toEqual({
      dueAt: Date.UTC(2026, 10, 28, 3, 0),
      staleAt: Date.UTC(2026, 10, 29, 3, 0),
    });
  });

  test("weekly: the interval comes from the cron itself", () => {
    // 2026-11-27 is a Friday; the cron fires on Sundays.
    const started = new Date(Date.UTC(2026, 10, 27, 12, 0));
    expect(owedAfter(parseCrontab("0 3 * * 0"), started)).toEqual({
      dueAt: Date.UTC(2026, 10, 29, 3, 0),
      staleAt: Date.UTC(2026, 11, 6, 3, 0),
    });
  });

  test("a cron that never fires owes nothing", () => {
    expect(
      owedAfter(parseCrontab("0 0 31 2 *"), new Date(Date.UTC(2026, 0, 1))),
    ).toEqual({ dueAt: null, staleAt: null });
  });
});

describe("backupRunDial", () => {
  const dial = (at: number) => ({
    kind: "unreachable" as const,
    host: "www.googleapis.com",
    code: "ENOTFOUND" as const,
    at,
  });
  const source = (outcome: "included" | "failed") =>
    outcome === "failed"
      ? {
          id: "db",
          name: "Databases",
          items: [],
          sizeBytes: 0,
          outcome,
          error: "boom",
        }
      : { id: "db", name: "Databases", items: [], sizeBytes: 0, outcome };
  const manifest = (outcome: "included" | "failed") => ({
    sources: [source(outcome)],
  });

  test("every failed target never reached its host: the newest explains the run", () => {
    expect(
      backupRunDial(manifest("included"), [
        { targetId: "local", ok: true },
        { targetId: "google-drive", ok: false, unreachable: dial(2) },
        { targetId: "other", ok: false, unreachable: dial(5) },
      ]),
    ).toEqual(dial(5));
  });

  test("a target answered, a failed source or an old row is a gap of its own", () => {
    expect(
      backupRunDial(manifest("included"), [
        { targetId: "google-drive", ok: false, unreachable: dial(2) },
        { targetId: "other", ok: false, detail: "403" },
      ]),
    ).toBeNull();
    expect(
      backupRunDial(manifest("failed"), [
        { targetId: "google-drive", ok: false, unreachable: dial(2) },
      ]),
    ).toBeNull();
    expect(backupRunDial({ sources: {} }, [])).toBeNull();
    expect(backupRunDial(null, null)).toBeNull();
  });
});
