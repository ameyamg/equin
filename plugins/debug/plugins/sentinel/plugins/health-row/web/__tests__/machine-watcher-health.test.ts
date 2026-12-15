/**
 * The Machine watcher health row's verdict: never green before it is read, loud
 * when main's watcher is down or its process is gone, grey while it starts, restarts or stops.
 */

import { ownFailure } from "@plugins/shell/plugins/health-report/web";
import { describe, expect, it } from "vitest";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import type {
  SentinelStatus,
  SentinelWatch,
  SignalKey,
} from "@plugins/debug/plugins/sentinel/plugins/status-file/core";
import type { SentinelStatusValue } from "@plugins/debug/plugins/sentinel/core";
import {
  createDateFormatter,
  DEFAULT_DATE_FORMAT_PREFS,
} from "@plugins/fields/plugins/date/plugins/format/core/testing";
import { machineWatcherVerdict } from "../internal/machine-watcher-health";

const FMT = createDateFormatter(DEFAULT_DATE_FORMAT_PREFS);

const refetch = () => Promise.resolve();

function settled(
  watch: SentinelWatch,
  duress: SentinelStatusValue["duress"] = null,
  disk: SentinelStatusValue["disk"] = "ok",
  cpu: SentinelStatusValue["cpu"] = null,
): ResourceResult<SentinelStatusValue> {
  return { status: "ready", data: { watch, duress, disk, cpu }, refetch };
}

function recorded(
  status: SentinelStatus,
  ownerAlive = true,
  duress: SentinelStatusValue["duress"] = null,
  disk: SentinelStatusValue["disk"] = "ok",
  cpu: SentinelStatusValue["cpu"] = null,
): ResourceResult<SentinelStatusValue> {
  return settled(
    { kind: "recorded", status, pid: 42, ownerAlive },
    duress,
    disk,
    cpu,
  );
}

describe("Machine watcher health row", () => {
  it("is unknown — not ok — while loading", () => {
    expect(
      machineWatcherVerdict(
        {
          status: "loading",
          refetch,
        },
        FMT,
      ),
    ).toEqual({ state: "unknown" });
  });

  it("is unknown with a reason when nothing was recorded or the file is unreadable", () => {
    expect(machineWatcherVerdict(settled({ kind: "none" }), FMT).state).toBe(
      "unknown",
    );
    const unreadable = machineWatcherVerdict(
      settled({ kind: "unreadable", reason: "not JSON" }),
      FMT,
    );
    expect(unreadable).toEqual({
      state: "unknown",
      summary: "The machine watcher's status file is unreadable: not JSON",
    });
  });

  it("is ok while running", () => {
    expect(
      machineWatcherVerdict(
        recorded({ state: "running", since: Date.now() }),
        FMT,
      ).state,
    ).toBe("ok");
  });

  it("asks for attention while running under duress, saying since when", () => {
    const since = new Date(2026, 8, 17, 18, 2).getTime();
    const verdict = machineWatcherVerdict(
      recorded({ state: "running", since: since - 60_000 }, true, {
        since,
        holding: ["locksWaiting"],
      }),
      FMT,
    );
    expect(verdict.state).toBe("attention");
    expect("ambient" in verdict).toBe(false);
    expect("transitioning" in verdict && verdict.transitioning).toBeFalsy();
    expect("summary" in verdict && verdict.summary).toMatch(
      /^Under duress since .*02.* · builds held back$/,
    );
  });

  it("marks the dot instead of colouring it while memory holds the duress", () => {
    const running = { state: "running", since: Date.now() } as const;
    const marksOf = (holding: SignalKey[]) => {
      const verdict = machineWatcherVerdict(
        recorded(running, true, { since: Date.now(), holding }),
        FMT,
      );
      expect(verdict.state).toBe("attention");
      return verdict.state === "attention"
        ? verdict.ambient?.map((m) => m.id)
        : undefined;
    };
    expect(marksOf(["decompressionsPerSec"])).toEqual(["memory"]);
    // Waiting out its calm dwell: still ambient, nothing to mark.
    expect(marksOf([])).toEqual([]);
    // Anything beyond the machine's memory still colours the dot.
    expect(marksOf(["decompressionsPerSec", "slowBackends"])).toBeUndefined();
  });

  it("asks for attention while the disk is low or filling fast, after duress", () => {
    const running = { state: "running", since: Date.now() } as const;
    expect(
      machineWatcherVerdict(recorded(running, true, null, "low"), FMT),
    ).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Disk space is running low",
    });
    expect(
      machineWatcherVerdict(recorded(running, true, null, "filling"), FMT)
        .state,
    ).toBe("attention");
    const both = machineWatcherVerdict(
      recorded(
        running,
        true,
        { since: Date.now(), holding: ["decompressionsPerSec"] },
        "filling",
      ),
      FMT,
    );
    expect("summary" in both && both.summary).toMatch(/^Under duress/);
    // The disk keeps the dot coloured: no ambient marks to hide it behind.
    expect("ambient" in both).toBe(false);
    expect(
      machineWatcherVerdict(recorded(running, true, null, null), FMT).state,
    ).toBe("ok");
  });

  it("is critical while the CPU is saturated, over a full disk and duress", () => {
    const running: SentinelStatus = { state: "running", since: 0 };
    const since = Date.UTC(2026, 11, 1, 1, 3, 50);
    const verdict = machineWatcherVerdict(
      recorded(running, true, { since, holding: [] }, "full", {
        since,
        demoted: 54,
      }),
      FMT,
    );
    expect(verdict.state).toBe("critical");
    expect(verdict.summary).toContain("CPU saturated since");
    expect(verdict.summary).toContain(
      "54 agent processes moved to the background",
    );
    expect(
      machineWatcherVerdict(
        recorded(running, true, null, "ok", { since, demoted: 0 }),
        FMT,
      ).summary,
    ).toContain("no agent's: look now");
  });

  it("is critical when the disk is full or will be within the hour, over duress", () => {
    const running = { state: "running", since: Date.now() } as const;
    expect(
      machineWatcherVerdict(
        recorded(
          running,
          true,
          { since: Date.now(), holding: ["decompressionsPerSec"] },
          "full-soon",
        ),
        FMT,
      ),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "The disk will be full within the hour at this rate",
    });
    expect(
      machineWatcherVerdict(recorded(running, true, null, "full"), FMT).state,
    ).toBe("critical");
  });

  it("does not claim duress when the watcher is not running", () => {
    const verdict = machineWatcherVerdict(
      recorded({ state: "stopped", since: Date.now() }, true, {
        since: Date.now(),
        holding: ["decompressionsPerSec"],
      }),
      FMT,
    );
    expect(verdict.state).toBe("info");
  });

  it("is grey, not critical, once main stopped it on its way out", () => {
    expect(
      machineWatcherVerdict(
        recorded({ state: "stopped", since: Date.now() }, false),
        FMT,
      ),
    ).toEqual({ state: "info", summary: "Stopped while main restarts" });
  });

  it("is critical when down, carrying the last error", () => {
    const verdict = machineWatcherVerdict(
      recorded({
        state: "down",
        since: Date.now(),
        deaths: 5,
        lastError: "runtimeNamespace() not declared",
      }),
      FMT,
    );
    expect(verdict.state).toBe("critical");
    expect("summary" in verdict && verdict.summary).toContain(
      "builds are not held back",
    );
    expect("summary" in verdict && verdict.summary).toContain(
      "runtimeNamespace() not declared",
    );
  });

  it("is critical when the process that wrote 'running' is gone", () => {
    expect(
      machineWatcherVerdict(
        recorded({ state: "running", since: Date.now() }, false),
        FMT,
      ),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Main is not running its machine watcher — builds are not held back when memory runs out",
    });
  });

  it("is grey while restarting: routine, it asks nothing of you", () => {
    expect(
      machineWatcherVerdict(
        recorded({
          state: "respawning",
          since: Date.now(),
          deaths: 2,
          lastError: null,
        }),
        FMT,
      ),
    ).toEqual({
      state: "info",
      summary: "Restarting after 2 crashes",
    });
    expect(
      machineWatcherVerdict(
        recorded({ state: "starting", since: Date.now() }),
        FMT,
      ),
    ).toEqual({ state: "info", summary: "Starting…" });
  });

  it("is attention when turned off, even with main gone", () => {
    expect(
      machineWatcherVerdict(
        recorded({ state: "disabled", since: Date.now() }, false),
        FMT,
      ).state,
    ).toBe("attention");
  });
});
