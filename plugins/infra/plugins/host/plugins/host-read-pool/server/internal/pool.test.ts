import { expect, test } from "bun:test";
// Installs the ambient entry context, so `runTracked` names an op class.
import "@plugins/infra/plugins/runtime-profiler/server";
import {
  readGateGauges,
  runTracked,
} from "@plugins/infra/plugins/runtime-profiler/core";
import { heavyReadLocalSlotCount, withHeavyReadSlot } from "./pool";

const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

// Regression: nested withHeavyReadSlot must be REENTRANT. Neither tier's
// semaphore is reentrant on its own, so before the fix a holder that acquired
// again parked on a gate only it could free — and with every local slot held by
// an outer holder that then nests (the warmup-executor × corpus-index shape),
// the whole heavy-read path deadlocked, freezing every live-state sub. See
// research/perfs/2026-07-10-read-admit-wedge-stuck-git-loaders.md.
//
// The test reproduces exactly that shape against the REAL two-tier gate:
// saturate the local tier with `heavyReadLocalSlotCount()` outer holders, then
// have one of them acquire again. Pre-fix the nested acquire waits forever
// (this test then fails by timeout); post-fix it runs immediately, consuming
// nothing. Uses the real host flock pool, so it needs `local` free host slots —
// true on any healthy box (local ≤ host by construction).
test("nested withHeavyReadSlot is reentrant — a saturated local gate cannot deadlock on itself", async () => {
  const local = heavyReadLocalSlotCount();
  let entered = 0;
  let nestedDone = false;
  let startNested!: () => void;
  const nestedGo = new Promise<void>((r) => (startNested = r));
  let releaseOuters!: () => void;
  const hold = new Promise<void>((r) => (releaseOuters = r));

  const outers = Promise.all(
    Array.from({ length: local }, (_, i) =>
      withHeavyReadSlot(async () => {
        entered++;
        if (i === 0) {
          await nestedGo;
          await withHeavyReadSlot(async () => {
            nestedDone = true;
          });
        }
        await hold;
      }),
    ),
  );

  // Wait until every local slot is genuinely held, so the nested acquire below
  // finds the gate fully saturated (the deadlock precondition).
  while (entered < local) await sleep(5);
  startNested();

  // Post-fix the nested body runs in microseconds; 3s is pure headroom. Pre-fix
  // it NEVER runs — bounded wait instead of hanging the suite.
  const deadline = Date.now() + 3_000;
  while (!nestedDone && Date.now() < deadline) await sleep(10);
  const nestedRanWhileSaturated = nestedDone;

  releaseOuters();
  await outers;
  expect(nestedRanWhileSaturated).toBe(true);
});

// Regression: the reentrant fast path holds only while the slot does. Work a
// holder starts and leaves running (a watch's pass, a timer) keeps the async
// context after the holder returns; on main 2026-12-02 a warm-up's restored
// watches ran 8 `git diff`s at once that way, with no slot at all
// (report-1796059415-fonzx5). Such work must queue at the gate like any other.
test("work started inside a holder that runs after its release queues at the gate", async () => {
  const local = heavyReadLocalSlotCount();
  let fireDetached!: () => void;
  const detachedGo = new Promise<void>((r) => (fireDetached = r));
  let detachedRan = false;
  let detached!: Promise<void>;

  await withHeavyReadSlot(async () => {
    // Started inside the holder, not awaited by it.
    detached = (async () => {
      await detachedGo;
      await withHeavyReadSlot(async () => {
        detachedRan = true;
      });
    })();
  });

  // The holder has released. Fill every local slot.
  let entered = 0;
  let releaseOthers!: () => void;
  const hold = new Promise<void>((r) => (releaseOthers = r));
  const others = Promise.all(
    Array.from({ length: local }, () =>
      withHeavyReadSlot(async () => {
        entered++;
        await hold;
      }),
    ),
  );
  while (entered < local) await sleep(5);

  fireDetached();
  await sleep(100);
  const ranWhileSaturated = detachedRan;

  releaseOthers();
  await others;
  await detached;
  expect(ranWhileSaturated).toBe(false);
  expect(detachedRan).toBe(true);
});

// Regression: one op class holds at most half the local gate. On main
// 2026-12-08 the Debug → Worktree cleanup scan queued 50 `git status` probes
// on the 2-slot local gate and a person's `attempt-work` read waited 13.3 s
// behind them (report-1796741243-14vopv). A fan-out under one entry label
// must leave a slot to every other op, however deep its own queue.
test("a fan-out of one op class leaves the local gate's other slots to other ops", async () => {
  const local = heavyReadLocalSlotCount();
  if (local < 2) return; // a one-slot gate has nothing to share
  const share = Math.floor(local / 2);
  // Judged on the LOCAL tier's admissions (its gauge's labelled holders), not
  // on bodies running: a body also waits for a host-wide flock slot that other
  // backends on the machine share.
  const localHolders = (label: string): number =>
    (readGateGauges()["heavy-read-local"]?.holders ?? []).filter(
      (h) => h.label === label,
    ).length;
  const until = async (ok: () => boolean): Promise<boolean> => {
    const deadline = Date.now() + 3_000;
    while (!ok() && Date.now() < deadline) await sleep(10);
    return ok();
  };

  let releaseFanOut!: () => void;
  const hold = new Promise<void>((r) => (releaseFanOut = r));
  const fanOut = Promise.all(
    Array.from({ length: local * 4 }, () =>
      runTracked("test:fan-out", () => withHeavyReadSlot(() => hold)),
    ),
  );
  const fanOutAdmitted = await until(
    () => localHolders("test:fan-out") >= share,
  );
  await sleep(50);
  const fanOutHeld = localHolders("test:fan-out");

  // Another op is admitted while the fan-out still holds and queues. Before
  // the share it queued behind the whole fan-out.
  const other = runTracked("test:other", () => withHeavyReadSlot(() => hold));
  const otherAdmitted = await until(() => localHolders("test:other") === 1);

  releaseFanOut();
  await Promise.all([fanOut, other]);
  expect(fanOutAdmitted).toBe(true);
  expect(fanOutHeld).toBe(share);
  expect(otherAdmitted).toBe(true);
});
