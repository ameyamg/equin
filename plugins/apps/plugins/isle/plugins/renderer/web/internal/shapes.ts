import { useEffect, useState } from "react";
import {
  adoptHomeCarve,
  homeCarveBuilt,
  islandsInPlay,
  type Placement,
  type WorldModel,
} from "@plugins/apps/plugins/isle/plugins/world/core";
import {
  bakeWorkersAvailable,
  leaseBakePool,
  type BakePool,
} from "./bake-pool";

/** Whether the island shapes a placement reads are in: `loading` while workers build them. */
export type IslandShapes = "loading" | "ready";

/**
 * Builds, in the bake workers, the island shapes (and the home carve) that
 * drawing `placement` or placing the next app reads (`islandsInPlay`), and
 * restores them into `M` — so the page never builds one in a long task. The
 * carve is asked for at mount (it reads nothing), each build once per page.
 * `loading` until they are in; `ready` at once when they already are, or when
 * there are no workers (the page builds each on first read, as before). A
 * shape a worker could not build is left to the page the same way.
 */
export function useIslandShapes(
  M: WorldModel | null,
  placement: Placement | null,
  workers = true,
): IslandShapes {
  const [error, setError] = useState<Error | null>(null);
  if (error) throw error;
  const inWorkers = workers && bakeWorkersAvailable();

  // The home carve reads nothing (not the seed, not the placement): started
  // at mount, so it is built while the world's reads are still on their way.
  const carveWanted = inWorkers && !homeCarveBuilt();
  const [carveSettled, setCarveSettled] = useState(false);
  useEffect(() => {
    if (!carveWanted) return;
    const lease = leaseBakePool();
    if (!lease) throw new Error("isle shapes: bake workers vanished");
    let live = true;
    void buildOnce(lease.pool, "carve", () =>
      lease.pool.carve().then((g) => {
        if (g !== "failed" && g !== "dropped") adoptHomeCarve(g);
      }),
    ).then(
      () => {
        if (live) setCarveSettled(true);
      },
      (err: unknown) => {
        if (live) setError(asError(err));
      },
    );
    return () => {
      live = false;
      lease.release();
    };
  }, [carveWanted]);

  const missing =
    M && placement
      ? islandsInPlay(M, placement).filter((I) => !I.plan.built())
      : [];
  const want = M ? `${M.seed}|${missing.map((I) => I.id).join(",")}` : "";
  const [done, setDone] = useState<string | null>(null);
  const shaping = inWorkers && missing.length > 0 && done !== want;

  useEffect(() => {
    if (!shaping || !M) return;
    const lease = leaseBakePool();
    if (!lease) throw new Error("isle shapes: bake workers vanished");
    let live = true;
    const { pool } = lease;
    void Promise.all(
      missing.map((I) =>
        buildOnce(pool, `${M.seed}:${I.id}`, () =>
          pool.shape(M, I).then((d) => {
            if (d !== "failed" && d !== "dropped") I.plan.restore(d);
          }),
        ),
      ),
    ).then(
      () => {
        if (live) setDone(want);
      },
      (err: unknown) => {
        if (live) setError(asError(err));
      },
    );
    return () => {
      live = false;
      lease.release();
    };
    // `want` names exactly what the effect builds (`missing`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shaping, want, M]);

  const carving =
    M !== null && placement !== null && carveWanted && !carveSettled;
  return shaping || carving ? "loading" : "ready";
}

const asError = (err: unknown): Error =>
  err instanceof Error ? err : new Error(String(err));

/**
 * The builds in flight on each pool, by what they build: an effect that runs
 * again (one more island in play, a re-render, the view mounted again) joins
 * the build already asked of the pool it leases instead of asking the workers
 * a second time. Never another pool's: a pool let go answers its builds
 * "dropped" (nothing built), and a joiner on the next pool would take that
 * for done.
 */
const inFlight = new WeakMap<BakePool, Map<string, Promise<void>>>();

function buildOnce(
  pool: BakePool,
  key: string,
  start: () => Promise<void>,
): Promise<void> {
  let builds = inFlight.get(pool);
  if (!builds) inFlight.set(pool, (builds = new Map()));
  let p = builds.get(key);
  if (!p) {
    const own = builds;
    p = start().finally(() => own.delete(key));
    builds.set(key, p);
  }
  return p;
}
