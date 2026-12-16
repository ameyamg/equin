import { heapStats } from "bun:jsc";
import { armAwakeDeadline } from "@plugins/packages/plugins/deadline/core";
import {
  CHECK_PASS_LINGERED_KIND,
  CheckPassLingeredPayloadSchema,
  LINGER_BOUND_MS,
  checkPassLingeredMessage,
  type CheckPassLingeredPayload,
} from "@plugins/reports/plugins/check-thread-stall/core";
import { fileReportFromProcess } from "@plugins/reports/plugins/outbox/plugins/file/core";

// A finished check process ends within a bound.
//
// After its verdict a check process has nothing left to do, and it ends the
// way every CLI ends: its event loop drains. That holds only while everything
// the pass started is released or unref'd, and nothing can check it: on
// 2026-12-16 a build's check child printed "done — all ok" and then sat 2 h at
// 0% CPU (main thread in kevent64; no child, no pipe, no socket, no lock fd)
// until it was killed, and its build failed with it. Bun cannot list what
// holds a loop (`process.getActiveResourcesInfo()` answers `[]`), so the
// handle went unnamed.
//
// So the command arms this once its verdict is delivered. Its timer is
// unref'd: it fires only when something ELSE still holds the loop open
// LINGER_BOUND_MS (awake) later. A healthy process has exited long before and
// never hears of it. When it fires, it names what JSC still holds (handle-like
// objects by type after a full collection, the callbacks of the live timers),
// prints it on stderr, files a `check-pass-lingered` report, and only then
// ends the process as the passing check it was.
//
// Compensates for: a check process ends only once every handle its pass
// started is released or unref'd, and nothing holds its code to that
// (task-1797424164-8fqvoy finds the 2026-12-16 handle). An explicit exit at the
// verdict would end the wait too, and hide every leak; this one names them.
// The fix for a filed report is in the handle's owner, never a wider bound.

/** JSC object types that can hold an event loop open. */
const HANDLE_TYPE =
  /Timeout|Immediate|Worker|MessagePort|Subprocess|ChildProcess|Socket|Listener|Server|Watcher|Interval/;

/**
 * Above this heap, the snapshot read is skipped. Its string and parse cost
 * ~3.5× the heap (measured: a 209 MB heap took RSS to 929 MB), and a process
 * that already passed must not be the one an 8 GB host's OOM killer takes.
 */
const HEAP_READ_MAX_BYTES = 256 * 1024 ** 2;

export interface CheckExitBound {
  runId: string;
  worktree: string;
  transcript: string;
}

/**
 * Arm the bound. Call once, after a PASSING verdict is printed and every
 * record is flushed (a failing one already ends the process itself, with its
 * own code); returns at once.
 */
export function armCheckExitBound(bound: CheckExitBound): void {
  const armedAt = performance.now();
  armAwakeDeadline(
    LINGER_BOUND_MS,
    () => void endLingeringPass(bound, performance.now() - armedAt),
    { unref: true },
  );
}

async function endLingeringPass(
  bound: CheckExitBound,
  lingeredMs: number,
): Promise<void> {
  const payload: CheckPassLingeredPayload =
    CheckPassLingeredPayloadSchema.parse({
      worktree: bound.worktree,
      runId: bound.runId,
      pid: process.pid,
      transcript: bound.transcript,
      lingeredMs,
      ...readLiveHandles(),
    });
  const message = checkPassLingeredMessage(payload);
  const filed = await fileReportFromProcess({
    kind: CHECK_PASS_LINGERED_KIND,
    message,
    data: payload,
  });
  const report =
    filed.outcome === "written"
      ? "report filed (Debug → Reports)"
      : filed.outcome === "refused"
        ? `report NOT filed: the outbox is full (${filed.pending} pending)`
        : `report NOT filed: ${String(filed.error)}`;
  const callbacks = payload.heap.read
    ? payload.heap.timerCallbacks
        .map((c) => `${c.name} ×${c.count}`)
        .join(", ") || "none"
    : `not read (${payload.heap.reason})`;
  console.error(
    `✗ ${message}. Live timers' callbacks: ${callbacks}. Something this pass ` +
      `started was never released; ${report}; run ${bound.runId}.`,
  );
  // The verdict delivered was a pass: exit as a passing check does.
  process.exit(0);
}

/**
 * What this process's heap still holds that can keep its event loop open,
 * after a full collection: handle-like objects by type, and the callback of
 * every live timer. Exported for its test.
 */
export function readLiveHandles(): Pick<
  CheckPassLingeredPayload,
  "liveHandles" | "heap"
> {
  Bun.gc(true);
  return { liveHandles: liveHandles(), heap: readTimerCallbacks() };
}

function liveHandles(): CheckPassLingeredPayload["liveHandles"] {
  const counts = heapStats().objectTypeCounts as Record<string, number>;
  return Object.entries(counts)
    .filter(([type]) => HANDLE_TYPE.test(type))
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

interface V8Snapshot {
  snapshot: {
    meta: {
      node_fields: string[];
      node_types: [string[]];
      edge_fields: string[];
      edge_types: [string[]];
    };
  };
  nodes: number[];
  edges: number[];
  strings: string[];
}

/**
 * The callback every live `Timeout` holds, by function name — read from a
 * heap snapshot, the one place JSC says what a timer would call.
 */
function readTimerCallbacks(): CheckPassLingeredPayload["heap"] {
  const heapSize = heapStats().heapSize;
  if (heapSize > HEAP_READ_MAX_BYTES)
    return {
      read: false,
      reason: `heap ${Math.round(heapSize / 1024 ** 2)} MB is over the ${HEAP_READ_MAX_BYTES / 1024 ** 2} MB cap for a snapshot read (it costs ~3.5× the heap)`,
    };
  let snap: V8Snapshot;
  try {
    snap = JSON.parse(
      Bun.generateHeapSnapshot("v8") as unknown as string,
    ) as V8Snapshot;
  } catch (err) {
    return { read: false, reason: `heap snapshot failed: ${String(err)}` };
  }
  const { meta } = snap.snapshot;
  const nodeWidth = meta.node_fields.length;
  const edgeWidth = meta.edge_fields.length;
  const nameAt = meta.node_fields.indexOf("name");
  const edgeCountAt = meta.node_fields.indexOf("edge_count");
  const typeAt = meta.node_fields.indexOf("type");
  const toAt = meta.edge_fields.indexOf("to_node");
  const edgeNameAt = meta.edge_fields.indexOf("name_or_index");
  const edgeTypeAt = meta.edge_fields.indexOf("type");
  const edgeTypes = meta.edge_types[0];
  const nodeTypes = meta.node_types[0];
  const counts = new Map<string, number>();
  let edge = 0;
  for (let n = 0; n < snap.nodes.length; n += nodeWidth) {
    const edgeCount = snap.nodes[n + edgeCountAt]!;
    if (snap.strings[snap.nodes[n + nameAt]!] === "Timeout") {
      for (let k = 0; k < edgeCount; k++) {
        const e = (edge + k) * edgeWidth;
        const kind = edgeTypes[snap.edges[e + edgeTypeAt]!];
        if (kind === "element" || kind === "hidden") continue;
        if (snap.strings[snap.edges[e + edgeNameAt]!] !== "callback") continue;
        const to = snap.edges[e + toAt]!;
        const isClosure = nodeTypes[snap.nodes[to + typeAt]!] === "closure";
        const name = snap.strings[snap.nodes[to + nameAt]!] ?? "";
        const label = !isClosure
          ? `(${name || "non-function"})`
          : name === "" || name === "Function"
            ? "anonymous"
            : name;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    edge += edgeCount;
  }
  return {
    read: true,
    timerCallbacks: [...counts]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}
