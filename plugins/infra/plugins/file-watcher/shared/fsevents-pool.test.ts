import { describe, expect, test } from "bun:test";
import type * as parcel from "@parcel/watcher";
import { createStreamPool, type StreamHost } from "./fsevents-pool";

/** A pool over a fake filesystem: inodes by path, the one stream's callback. */
function fakePool() {
  const inodes = new Map<string, number>([
    ["/w", 1],
    ["/w/sub", 2],
  ]);
  let callback: parcel.SubscribeCallback | null = null;
  const host: StreamHost = {
    open: (_real, cb) => {
      callback = cb;
      return Promise.resolve({ unsubscribe: () => Promise.resolve() });
    },
    realpath: (p) => Promise.resolve(p),
    inodeOf: (p) => Promise.resolve(inodes.get(p) ?? null),
  };
  const fire = (err: Error | null, events: parcel.Event[]) => {
    if (callback === null) throw new Error("no stream opened");
    callback(err, events);
  };
  return { pool: createStreamPool(host), inodes, fire };
}

function rider(dir: string) {
  const seen = { gone: 0, lost: 0 };
  return {
    seen,
    rider: {
      dir,
      depth: "subtree" as const,
      onEvents: () => {},
      onLost: () => {
        seen.lost += 1;
      },
      onGone: () => {
        seen.gone += 1;
      },
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("fsevents pool: dropped events", () => {
  test("a drop that names nothing still finds the stream's root gone", async () => {
    const { pool, inodes, fire } = fakePool();
    const root = rider("/w");
    await pool.ride(root.rider);
    inodes.delete("/w");
    // The drop notice carries no event: the root's own delete was dropped.
    fire(new Error("Events were dropped by the FSEvents client."), []);
    await settle();
    expect(root.seen.lost).toBe(1);
    expect(root.seen.gone).toBe(1);
  });

  test("a drop finds a rider's dir replaced below the root", async () => {
    const { pool, inodes, fire } = fakePool();
    const root = rider("/w");
    const sub = rider("/w/sub");
    await pool.ride(root.rider);
    await pool.ride(sub.rider);
    inodes.set("/w/sub", 3);
    fire(new Error("Events were dropped by the FSEvents client."), []);
    await settle();
    expect(sub.seen.gone).toBe(1);
    expect(root.seen.gone).toBe(0);
  });

  test("a batch with no drop and no event looks at nothing", async () => {
    const { pool, inodes, fire } = fakePool();
    const root = rider("/w");
    await pool.ride(root.rider);
    inodes.delete("/w");
    fire(null, []);
    await settle();
    expect(root.seen.gone).toBe(0);
  });
});
