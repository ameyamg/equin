import { watch, type FSWatcher } from "node:fs";
import {
  joinAppPath,
  type AppPath,
} from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { mkdir, open, rename, writeFile } from "node:fs/promises";
import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { clockStampNow } from "@plugins/packages/plugins/sleep-clock/core";
import { createCoalescer } from "@plugins/packages/plugins/coalesce/core";
import type {
  CapacityFeed,
  CapacityFollow,
} from "@plugins/packages/plugins/host-semaphore/server";
import {
  admissionSlots,
  admittedSinceReading,
  fleetAdmission,
  FLEET_MEMORY_LEASE_MS,
  FleetMemoryReadingSchema,
  laneCapacity,
  type FleetAdmission,
  type FleetMemoryReading,
  type Lane,
} from "@plugins/infra/plugins/host/plugins/host-admission/core";
import { cpuHoldersDir, fleetMemoryDir } from "../../data-dirs";
import { listCpuHolders } from "./holders";

// The fleet memory reading as a host-wide file: one writer (main's owner
// sampler, every 30 s), read by every `cpu` grant acquire in every process —
// and FOLLOWED by every one that waits. A file, like the duress latch: no DB,
// no socket, readable by a CLI with no backend around it. The math is `core`'s
// `fleetAdmission`; this is only the channel.
//
// Beside it, the live holder markers (`locks/cpu-holders/`): a share admitted
// since the reading is booked its whole reservation at once
// (`admittedSinceReading`), not one quantum per slot until the next reading.

const FILENAME = "fleet-memory.json";

/** Write one reading, atomically (a reader never sees half a file). */
export async function publishFleetMemory(
  reading: FleetMemoryReading,
  dir: AppPath = fleetMemoryDir.path,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const tmp = joinAppPath(dir, `${FILENAME}.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(FleetMemoryReadingSchema.parse(reading)));
  await rename(tmp, joinAppPath(dir, FILENAME));
}

/** The latest reading, or `null` when none was ever written. */
async function readFleetReading(
  dir: AppPath,
): Promise<FleetMemoryReading | null> {
  let raw: string;
  try {
    raw = await readFile(joinAppPath(dir, FILENAME), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  // A malformed file is a writer bug: parse throws, loudly.
  return FleetMemoryReadingSchema.parse(JSON.parse(raw));
}

/** Where admission reads from: the reading's directory and the holder markers'. */
export interface FleetDirs {
  reading: AppPath;
  holders: AppPath;
}

const FLEET_DIRS: FleetDirs = {
  get reading() {
    return fleetMemoryDir.path;
  },
  get holders() {
    return cpuHoldersDir.path;
  },
};

/**
 * What admission acts on now: the reading on disk, and every live holder it
 * has not measured yet, booked at its reservation.
 */
export async function readFleetAdmission(
  dirs: FleetDirs = FLEET_DIRS,
): Promise<FleetAdmission> {
  const reading = await readFleetReading(dirs.reading);
  const admitted =
    reading === null
      ? []
      : admittedSinceReading(reading, await listCpuHolders(dirs.holders));
  return fleetAdmission(reading, clockStampNow(), undefined, admitted);
}

/**
 * The `cpu` pool capacity one acquire in `lane` may use, as a feed the acquire
 * follows while it waits (`AcquireHooks.capacity`): `laneCapacity` of the
 * admission window, re-derived on every write of the reading and once more
 * when the reading's lease runs out — so a waiter hears the window widen (or
 * shrink, or fall to the unmeasured floor) the moment it does, instead of
 * waiting inside the window it queued in.
 *
 * `onAdmission` hears every admission state the feed acts on (the first, then
 * each one that moves the capacity), for the words a waiter shows and for the
 * unmeasured report.
 *
 * Push-based: per waiting acquire, one non-persistent `fs.watch` on the
 * reading's directory (the reading is renamed into place, which the directory
 * reports) and one on the holder markers' (a share admitted or released moves
 * what is booked), plus one timer for the lease's end — a deadline the
 * reading itself names, not a poll.
 */
export function fleetCapacity(
  lane: Lane,
  onAdmission: (admission: FleetAdmission) => void,
  dirs: FleetDirs = FLEET_DIRS,
): CapacityFeed {
  const capacityOf = (a: FleetAdmission): number =>
    laneCapacity(admissionSlots(a), lane);
  return {
    read: async () => {
      const admission = await readFleetAdmission(dirs);
      onAdmission(admission);
      return capacityOf(admission);
    },
    follow: async (onMove, onFail) => {
      // What was last handed out: the capacity (a move is a change of it) and
      // the admission's kind (measured ↔ unmeasured is news even at one
      // capacity — the unmeasured report rides it).
      let delivered:
        { capacity: number; kind: FleetAdmission["kind"] } | undefined;
      const followed = await followFleetAdmission(
        (admission) => {
          const capacity = capacityOf(admission);
          const previous = delivered;
          if (
            previous?.capacity === capacity &&
            previous.kind === admission.kind
          )
            return;
          delivered = { capacity, kind: admission.kind };
          onAdmission(admission);
          if (previous !== undefined && previous.capacity !== capacity)
            onMove(capacity);
        },
        onFail,
        dirs,
      );
      if (delivered === undefined) {
        await followed.stop();
        throw new Error(
          "fleetCapacity: the first evaluation delivered nothing",
        );
      }
      const latest = delivered;
      const follow: CapacityFollow = {
        // The latest delivered, read when the caller reads it: a write that
        // landed while the first read ran is evaluated after it.
        get capacity() {
          return (delivered ?? latest).capacity;
        },
        stop: followed.stop,
      };
      return follow;
    },
  };
}

/** A running {@link followFleetAdmission}. */
export interface FleetFollow {
  /** Stop watching; resolves once no evaluation is in flight. */
  stop(): Promise<void>;
}

/**
 * Evaluate the admission at once and again at EVERY event that can move it —
 * each write of the reading, each holder marker published or released, the
 * reading's lease running out — handing each evaluation to `onEvaluate`,
 * moved or not. A holder released frees a slot without moving the window,
 * which only an evaluation of every event sees (`withHostGrant`'s growth).
 *
 * Push-based: one non-persistent `fs.watch` on the reading's directory (the
 * reading is renamed into place, which the directory reports), one on the
 * holder markers', and one timer for the lease's end — a deadline the reading
 * itself names, not a poll. Evaluations run one at a time, so an older read
 * never lands after a newer one. The first evaluation's failure is thrown;
 * a later one, or a broken watch, stops the follow and goes to `onFail`.
 */
export async function followFleetAdmission(
  onEvaluate: (admission: FleetAdmission) => void,
  onFail: (err: unknown) => void,
  dirs: FleetDirs = FLEET_DIRS,
): Promise<FleetFollow> {
  // `fs.watch` throws ENOENT on a missing directory, and the directory
  // appears only with main's first reading — mint it so the watch hears it.
  await mkdir(dirs.reading, { recursive: true });
  await mkdir(dirs.holders, { recursive: true });
  let stopped = false;
  let leaseEnd: ReturnType<typeof setTimeout> | undefined;
  // Until the first evaluation has settled, its failure is the follow's
  // own (thrown to the caller); after, a failed re-read fails the follow.
  let starting = true;
  const fail = (err: unknown): void => {
    if (stopped) return;
    stop();
    onFail(err);
  };
  const evaluate = async (): Promise<void> => {
    const admission = await readFleetAdmission(dirs);
    if (stopped) return;
    clearTimeout(leaseEnd);
    // The lease ends with no write when the sampler has stopped: that
    // instant is when admission turns unmeasured, so be there for it.
    // Never later than one lease from now, so a reading stamped in the
    // future cannot overflow the timer into a re-read loop. The lease is
    // awake time and this timer runs through sleep, so after a nap it
    // fires early: the re-read finds the lease still running and re-arms.
    if (admission.kind === "measured")
      leaseEnd = setTimeout(
        () => reread.trigger(),
        Math.min(Math.max(0, admission.leaseLeftMs), FLEET_MEMORY_LEASE_MS) + 1,
      ).unref();
    onEvaluate(admission);
  };
  // Every evaluation, the first included, runs through this one coalescer:
  // one at a time, so an older read can never land after a newer one and
  // put back a window that has since moved.
  const reread = createCoalescer({
    name: "fleet-memory.reread",
    run: () =>
      evaluate().catch((err: unknown) => {
        if (starting) throw err;
        fail(err);
      }),
  });
  // Not persistent: the watch must never keep a process alive on its own.
  const watchers: FSWatcher[] = [
    watch(dirs.reading, { persistent: false }, (_event, filename) => {
      // A null filename is a platform edge: re-read, it costs one read.
      if (filename === null || filename === FILENAME) reread.trigger();
    }),
    // A marker is renamed into place when its share is held and unlinked
    // when released; a temp file being written is not news yet.
    watch(dirs.holders, { persistent: false }, (_event, filename) => {
      if (filename === null || !filename.endsWith(".tmp")) reread.trigger();
    }),
  ];
  // Losing a watch would leave the follower in a window nothing updates —
  // the very defect this exists for. Fail it, loudly.
  for (const w of watchers) w.on("error", fail);
  function stop(): void {
    stopped = true;
    clearTimeout(leaseEnd);
    for (const w of watchers) w.close();
  }
  // Armed before this first read, so no write falls between the two.
  try {
    await reread.run();
  } catch (err) {
    stop();
    throw err;
  } finally {
    starting = false;
  }
  return {
    stop: async () => {
      stop();
      await reread.settled();
    },
  };
}

/**
 * Claim the right to report one unmeasured episode, host-wide: true for the
 * first acquire of the episode on the whole machine, false for every other.
 * An episode is the reading it outlived (`sampledAt`), or none ever written —
 * so an outage of hours files one report, not one per build, check and test of
 * every agent (which would fill the report outbox's cap and crowd out every
 * other process's reports while main is down).
 *
 * The claim is an exclusive create of a marker beside the reading: atomic
 * across processes, and gone with the directory when it is reclaimed.
 */
export async function claimUnmeasuredEpisode(
  admission: Extract<FleetAdmission, { kind: "unmeasured" }>,
  dir: AppPath = FLEET_DIRS.reading,
): Promise<boolean> {
  const episode =
    admission.sampledAt === null ? "absent" : `stale-${admission.sampledAt}`;
  await mkdir(dir, { recursive: true });
  try {
    const marker = await open(
      joinAppPath(dir, `unmeasured-${episode}.reported`),
      "wx",
    );
    await marker.close();
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
}
