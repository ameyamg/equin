import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  ownFailure,
  type HealthMark,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import type {
  DiskAlarm,
  SignalKey,
} from "@plugins/debug/plugins/sentinel/plugins/status-file/core";
import type { SentinelStatusValue } from "@plugins/debug/plugins/sentinel/core";

/** What a dead or missing watcher costs, said once so every critical row agrees. */
const CONSEQUENCE = "builds are not held back when memory runs out";

/** The longest stretch of a worker error the one-line summary carries. */
const ERROR_MAX = 120;

function clampOneLine(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length <= ERROR_MAX ? flat : `${flat.slice(0, ERROR_MAX - 1)}…`;
}

function withError(summary: string, lastError: string | null): string {
  return lastError === null
    ? summary
    : `${summary} — last error: ${clampOneLine(lastError)}`;
}

/**
 * The row's verdict for a disk that needs a look; `ok` has none (the watcher's
 * own "Running since" stands). The numbers live in the glance, which follows
 * every tick — this summary changes only when the verdict does.
 */
const DISK_STATUS: Record<DiskAlarm, HealthStatus | null> = {
  ok: null,
  low: {
    state: "attention",
    summary: "Disk space is running low",
    causedBy: ownFailure,
  },
  filling: {
    state: "attention",
    causedBy: ownFailure,
    summary: "The disk is filling fast — something is writing a lot",
  },
  "full-soon": {
    state: "critical",
    causedBy: ownFailure,
    summary: "The disk will be full within the hour at this rate",
  },
  full: {
    state: "critical",
    summary: "The disk is almost full",
    causedBy: ownFailure,
  },
};

/**
 * The machine resource each duress signal measures, and the mark the dot shows
 * while it holds builds back. `null`: not the machine's own memory (the
 * database, a slow worktree) — duress from one of those still colours the dot.
 */
const SIGNAL_MARK: Record<SignalKey, HealthMark | null> = {
  decompressionsPerSec: {
    id: "memory",
    icon: symbol("stacks"),
    label: "Builds held back: memory is tight",
  },
  locksWaiting: null,
  blkReadDeltaMs: null,
  slowBackends: null,
};

/**
 * The dot's marks for a duress held by `holding`, or `null` when some signal
 * is not the machine's memory. Duress from memory is routine —
 * the watcher is already holding builds back — so it marks the dot rather
 * than colouring it. Empty while it waits out its calm dwell.
 */
export function duressMarks(
  holding: readonly SignalKey[],
): HealthMark[] | null {
  const marks: HealthMark[] = [];
  for (const key of holding) {
    const mark = SIGNAL_MARK[key];
    if (mark === null) return null;
    if (!marks.some((m) => m.id === mark.id)) marks.push(mark);
  }
  return marks.sort((a, b) => a.id.localeCompare(b.id));
}

export function clockTime(at: number, fmt: DateFormatter): string {
  return fmt.time(at);
}

/**
 * The Machine watcher row's verdict from the `sentinel.status` read.
 *
 * - still loading → `unknown` with no summary (never green before it is read);
 * - no status recorded, or an unreadable file → `unknown` with the reason;
 * - turned off in config → `attention`;
 * - `stopped` → `info` (grey): main stopped it on its way out, so its process
 *   being gone is expected — the restart's next host writes `starting`;
 * - otherwise the process that wrote the status is gone → `critical`, whatever
 *   it said;
 * - `down` → `critical`; `starting` / `respawning` → `info` (grey): a restart
 *   is routine and the watcher recovers on its own, it asks nothing of you —
 *   five crashes in a row turn it `down`, which does; `running` → `ok`, or
 *   steady `attention` while the duress latch is up. Red means the watcher is broken and needs you; duress is the machine
 *   under load with the watcher already handling it (builds held back), so it
 *   asks for a look, not an intervention. Duress held by memory alone is
 *   ambient: the dot stays green with a memory mark (`duressMarks`).
 * - while running, CPU saturation first: `critical` — normal-priority work
 *   holding nearly every core can panic macOS (2026-12-01);
 * - then the disk verdict: `critical` when it is (nearly) full or
 *   will be within the hour — that needs you, and outranks duress —, else
 *   `attention` when it is low or filling fast (after duress).
 */
export function machineWatcherVerdict(
  result: ResourceResult<SentinelStatusValue>,
  fmt: DateFormatter,
): HealthStatus {
  if (result.status === "loading") return { state: "unknown" };
  if (result.status === "error") {
    return {
      state: "unknown",
      summary: "Couldn't load the machine watcher's status",
    };
  }

  const { watch, duress, disk, cpu } = result.data;
  switch (watch.kind) {
    case "none":
      return {
        state: "unknown",
        summary: "Main has not reported a machine watcher status yet",
      };
    case "unreadable":
      return {
        state: "unknown",
        summary: `The machine watcher's status file is unreadable: ${clampOneLine(watch.reason)}`,
      };
    case "recorded":
      break;
  }

  const status = watch.status;
  if (status.state === "disabled") {
    return {
      state: "attention",
      causedBy: ownFailure,
      summary: `The machine watcher is turned off in config — ${CONSEQUENCE}`,
    };
  }
  if (status.state === "stopped") {
    return { state: "info", summary: "Stopped while main restarts" };
  }
  if (!watch.ownerAlive) {
    return {
      state: "critical",
      causedBy: ownFailure,
      summary: `Main is not running its machine watcher — ${CONSEQUENCE}`,
    };
  }
  switch (status.state) {
    case "running": {
      // First: normal-priority work on every core starves darwinbg threads,
      // and on 2026-12-01 that ended in a kernel watchdog panic.
      if (cpu !== null) {
        return {
          state: "critical",
          causedBy: ownFailure,
          summary: `CPU saturated since ${clockTime(cpu.since, fmt)} by normal-priority work${cpu.demoted > 0 ? ` · ${String(cpu.demoted)} agent process${cpu.demoted === 1 ? "" : "es"} moved to the background` : " · no agent's: look now"}`,
        };
      }
      const diskStatus = disk === null ? null : DISK_STATUS[disk];
      if (diskStatus?.state === "critical") return diskStatus;
      if (duress !== null) {
        const summary = `Under duress since ${clockTime(duress.since, fmt)} · builds held back`;
        // A low or filling disk on top keeps the dot coloured: it would
        // otherwise hide behind a mark that only says the machine is busy.
        const marks = diskStatus ? null : duressMarks(duress.holding);
        return marks === null
          ? { state: "attention", summary, causedBy: ownFailure }
          : {
              state: "attention",
              summary,
              ambient: marks,
              causedBy: ownFailure,
            };
      }
      if (diskStatus) return diskStatus;
      return {
        state: "ok",
        summary: `Running since ${clockTime(status.since, fmt)}`,
      };
    }
    case "starting":
      return { state: "info", summary: "Starting…" };
    case "respawning":
      return {
        state: "info",
        summary: withError(
          status.deaths === 1
            ? "Restarting after a crash"
            : `Restarting after ${String(status.deaths)} crashes`,
          status.lastError,
        ),
      };
    case "down":
      return {
        state: "critical",
        causedBy: ownFailure,
        summary: withError(
          `The machine watcher is not running — ${CONSEQUENCE}`,
          status.lastError,
        ),
      };
  }
}
