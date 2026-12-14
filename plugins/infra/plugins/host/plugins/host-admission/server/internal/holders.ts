import {
  defineFileSink,
  readHistory,
} from "@plugins/infra/plugins/file-sink/core";
import type { AppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import {
  CpuHolderMarkerSchema,
  HolderPeakRecordSchema,
  type CpuHolderMarker,
  type HolderPeakRecord,
} from "@plugins/infra/plugins/host/plugins/host-admission/core";
import { cpuHoldersDir, holderPeaksLogDir } from "../../data-dirs";
import { listMarkers, publishMarker, type HeldMarker } from "./markers";

// Who holds the `cpu` pool, and what each holder has been measured to use.
//
// The pool's slots are bare flock files: they say how many are held, never by
// whom, so a held slot could only be charged one fixed quantum. A holder now
// publishes a marker beside them for its share's life — its pid (the process
// tree it is measured on), its kind of work and its units — a flocked marker
// (`./markers`): the lock is the liveness.

// The last `since` this process published: a holder's identity in the fleet
// reading is pid + since, so two shares of one process taken in the same
// millisecond must not share it (the second would read as already measured).
let lastSince = 0;

/**
 * A published holder marker; `release()` unlinks it and drops its lock.
 * `since` is the identity it was published under.
 */
export type HeldCpuShare = HeldMarker & { readonly since: number };

/**
 * Publish this process's holder marker for one share and lock it until
 * `release()` (or death).
 */
export async function publishCpuHolder(
  marker: Omit<CpuHolderMarker, "v" | "pid">,
  dir: AppPath = cpuHoldersDir.path,
): Promise<HeldCpuShare> {
  const since = (lastSince = Math.max(marker.since, lastSince + 1));
  const held = await publishMarker(dir, CpuHolderMarkerSchema, {
    v: 1,
    pid: process.pid,
    ...marker,
    since,
  });
  return { release: held.release, since };
}

/**
 * Publish a grown share's marker again at its new `units`, under the SAME
 * identity (pid + `since`), after its old marker was released — so the
 * sampler reads one holder that grew, never a holder that ended and another
 * that began (its narrow first minutes recorded as a whole hold), and never
 * two markers of one share at once (read as a second share of the process,
 * which is never recorded).
 */
export async function republishCpuHolder(
  marker: Omit<CpuHolderMarker, "v" | "pid">,
  dir: AppPath = cpuHoldersDir.path,
): Promise<HeldCpuShare> {
  const held = await publishMarker(dir, CpuHolderMarkerSchema, {
    v: 1,
    pid: process.pid,
    ...marker,
  });
  return { release: held.release, since: marker.since };
}

/**
 * Every live holder on the host. A live marker this code cannot read —
 * written by a CLI of another version (a work this one does not know,
 * another marker version) — is left out: its slots are then charged as
 * unrecorded, a whole quantum each, the conservative side. Throwing would
 * stop main's sampler on every tick for as long as that holder lives, and
 * with it the fleet reading admission runs on.
 */
export async function listCpuHolders(
  dir: AppPath = cpuHoldersDir.path,
): Promise<CpuHolderMarker[]> {
  return await listMarkers(dir, CpuHolderMarkerSchema);
}

const PEAKS_FILE = holderPeaksLogDir.file("holder-peaks.jsonl");

// ~200 bytes a line: 2 MB × 3 files holds ~30k holders — weeks of this host's.
const MAX_LINES = 50_000;
const peaksSink = defineFileSink({
  id: "cpu-holder-peaks",
  description:
    "One JSONL line per finished cpu grant share on this host: its kind of work, units, lane and the largest footprint its process tree was read at — what each kind of work's memory reservation is derived from.",
  path: PEAKS_FILE,
  maxBytes: 2 * 1024 * 1024,
  keep: 2,
});

/** Append one finished holder's measurement to the ledger. */
export async function recordHolderPeak(
  record: HolderPeakRecord,
): Promise<void> {
  await peaksSink.append(JSON.stringify(HolderPeakRecordSchema.parse(record)));
}

/** The ledger as read: its records, and the lines it could not read. */
export interface HolderPeaks {
  /** Every readable record since the cut, oldest first. */
  records: HolderPeakRecord[];
  /**
   * Lines left out: torn (a crash mid-append, then a later append) or of a
   * shape this version does not read (another version's work). Said, never
   * thrown — a throw here would stop the fleet reading on every tick.
   */
  unreadable: number;
}

/** Every recorded holder since `sinceMs`, oldest first. */
export async function readHolderPeaks(sinceMs: number): Promise<HolderPeaks> {
  const lines = await readHistory(PEAKS_FILE, {
    before: null,
    notBefore: null,
    limit: MAX_LINES,
  });
  const records: HolderPeakRecord[] = [];
  let unreadable = 0;
  for (const { text } of lines) {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      unreadable++;
      continue;
    }
    const r = HolderPeakRecordSchema.safeParse(json);
    if (!r.success) {
      unreadable++;
      continue;
    }
    if (Date.parse(r.data.t) >= sinceMs) records.push(r.data);
  }
  // `readHistory` reads newest first; a work's latest holders are its last.
  records.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  return { records, unreadable };
}
