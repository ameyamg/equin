import { describe, expect, test } from "bun:test";
import type { DayRow } from "./rank";
import {
  attributeRecoveries,
  rankRecovery,
  type RecoveryAt,
  type RestartAt,
} from "./recovery";

const T0 = Date.parse("2026-12-18T12:00:00Z");
const at = (ms: number) => new Date(T0 + ms);

function restart(boot: string, readyMs: number): RestartAt {
  return { boot, readyAt: at(readyMs), commit: `c-${boot}` };
}

function rec(
  droppedMs: number,
  awakeMs: number,
  over: Partial<RecoveryAt> = {},
): RecoveryAt {
  return {
    socket: "worktree",
    droppedAt: at(droppedMs),
    endedAt: at(droppedMs + awakeMs),
    awakeMs,
    censored: false,
    excluded: false,
    automated: false,
    ...over,
  };
}

function gate(boot: string, over: Partial<DayRow> = {}): DayRow {
  return {
    boot,
    readyAt: at(0),
    commit: null,
    source: "slow-op",
    op: "wait read-admit",
    count: 200,
    totalMs: 600_000,
    maxMs: 4_000,
    calls: 0,
    splitMs: 0,
    cpuMs: 0,
    stalledMs: 0,
    dbMs: 0,
    ioMs: 0,
    otherAwaitedMs: 0,
    queued: true,
    sample: "s",
    ...over,
  };
}

describe("attributeRecoveries", () => {
  const restarts = [restart("a", 0), restart("b", 600_000)];

  test("a drop at the swap (a beat after ready) is that restart's", () => {
    const m = attributeRecoveries(restarts, [
      rec(300, 2_000),
      rec(600_400, 8_000),
    ]);
    expect(m.get("a")?.map((r) => r.awakeMs)).toEqual([2_000]);
    expect(m.get("b")?.map((r) => r.awakeMs)).toEqual([8_000]);
  });

  test("a drop before a cold boot's ready counts for that boot when it ended on it", () => {
    const m = attributeRecoveries(restarts, [rec(580_000, 25_000)]);
    expect(m.get("b")?.map((r) => r.awakeMs)).toEqual([25_000]);
  });

  test("a network blip between restarts recovered onto the same backend counts for none", () => {
    const m = attributeRecoveries(restarts, [rec(300_000, 1_500)]);
    expect(m.size).toBe(0);
  });

  test("a swap slowed by a loaded host (drop seconds after ready) is still that restart's herd", () => {
    const m = attributeRecoveries(restarts, [rec(612_000, 4_000)]);
    expect(m.get("b")?.map((r) => r.awakeMs)).toEqual([4_000]);
  });

  test("a backend that died right after ready: its tabs' wait is the next restart's, not its own", () => {
    const close = [restart("a", 0), restart("b", 20_000)];
    const m = attributeRecoveries(close, [rec(3_000, 18_000)]);
    expect([...m.keys()]).toEqual(["b"]);
  });

  test("a recovery cut at the cap before a slow cold boot answered counts, censored, for that boot", () => {
    const slow = [restart("a", 0), restart("b", 690_000)];
    const cut = rec(600_000, 60_000, { censored: true });
    expect(attributeRecoveries(slow, [cut]).get("b")).toEqual([cut]);
    // No restart within reach of the drop: an outage, not a restart.
    const far = [restart("a", 0), restart("b", 1_300_000)];
    expect(attributeRecoveries(far, [cut]).size).toBe(0);
  });

  test("only a person's visible wait on the backend's socket counts", () => {
    const m = attributeRecoveries(restarts, [
      rec(300, 2_000, { excluded: true }),
      rec(300, 2_000, { automated: true }),
      rec(300, 2_000, { automated: null }),
      rec(300, 2_000, { socket: "central" }),
    ]);
    expect(m.size).toBe(0);
  });

  test("a drop after the last restart finds none", () => {
    expect(attributeRecoveries(restarts, [rec(900_000, 1_000)]).size).toBe(0);
  });
});

describe("rankRecovery", () => {
  test("files nothing when every restart's tabs came back under the bar, however large the gates' sums", () => {
    const restarts = [restart("a", 0), restart("b", 600_000)];
    const ranked = rankRecovery({
      day: "2026-12-18",
      dayRestarts: restarts,
      replayedRestarts: 2,
      byBoot: attributeRecoveries(restarts, [
        rec(100, 3_500),
        rec(600_100, 4_900),
      ]),
      rows: [gate("a", { totalMs: 287_000 }), gate("b")],
      loadByMinute: new Map(),
    });
    expect(ranked).toBeNull();
  });

  test("judges each restart by its slowest visible tab, with its gates and load as evidence", () => {
    const restarts = [
      restart("a", 0),
      restart("b", 600_000),
      restart("c", 1_200_000),
    ];
    const ranked = rankRecovery({
      day: "2026-12-18",
      dayRestarts: restarts,
      replayedRestarts: 3,
      byBoot: attributeRecoveries(restarts, [
        rec(100, 2_000),
        rec(600_100, 9_100),
        rec(600_100, 1_000),
        rec(1_200_100, 3_000),
      ]),
      rows: [
        gate("b", { maxMs: 5_000, totalMs: 5_000, count: 3 }),
        gate("c", { totalMs: 900_000 }),
        gate("b", {
          op: "loader prototypes.list",
          queued: false,
          totalMs: 4_000,
        }),
      ],
      loadByMinute: new Map([[T0 + 600_000, 112]]),
    });
    expect(ranked).not.toBeNull();
    const d = ranked!.payload;
    expect(d).toMatchObject({
      measure: "recovery",
      measuredRestarts: 3,
      tabs: 4,
      totalTabMs: 15_100,
      p50Ms: 3_000,
      maxMs: 9_100,
      slowRestarts: 1,
    });
    expect(d.slowest).toEqual([
      {
        readyAt: at(600_000).toISOString(),
        commit: "c-b",
        tabMs: 9_100,
        tabs: 2,
        censored: false,
        load1: 112,
        gates: [
          { op: "wait read-admit", maxMs: 5_000, totalMs: 5_000, count: 3 },
        ],
        work: [
          { source: "slow-op", op: "loader prototypes.list", totalMs: 4_000 },
        ],
      },
    ]);
    // The day's gate: in both restarts, one of them slow — listed, not ranked by its 905 s sum.
    expect(d.gates).toEqual([
      {
        op: "wait read-admit",
        restarts: 2,
        slowRestarts: 1,
        maxMs: 5_000,
        totalMs: 905_000,
      },
    ]);
    expect(ranked!.commit).toBe("c-b");
    expect(ranked!.message).toBe(
      "Tabs waited 5.0s or more to be live again after 1 of 3 restarts on 2026-12-18 (slowest 9.1s; 3.0s median, 9.1s p95 per restart)",
    );
  });
});
