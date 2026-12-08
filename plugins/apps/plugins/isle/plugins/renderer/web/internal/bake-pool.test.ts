import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { BakePool } from "./bake-pool";

// A worker that never answers: every job stays pending until the pool lets it go.
class SilentWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  posted: unknown[] = [];
  terminated = false;
  postMessage(m: unknown): void {
    this.posted.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const g = globalThis as { Worker?: unknown };
let saved: unknown;
let workers: SilentWorker[];

beforeEach(() => {
  saved = g.Worker;
  workers = [];
  g.Worker = class extends SilentWorker {
    constructor() {
      super();
      workers.push(this);
    }
  };
});
afterEach(() => {
  g.Worker = saved;
});

const bmp = {} as ImageBitmap;

describe("BakePool", () => {
  test("a pool let go answers what it holds 'dropped', never 'failed' (the page would bake it)", async () => {
    const pool = new BakePool();
    const pending = [pool.solid(bmp), pool.solid(bmp), pool.ocean()];
    pool.dispose();
    expect(await Promise.all(pending)).toEqual([
      "dropped",
      "dropped",
      "dropped",
    ]);
    expect(pool.working).toBe(false);
    expect(workers.every((w) => w.terminated)).toBe(true);
  });

  test("a job asked after the pool was let go is 'dropped'", async () => {
    const pool = new BakePool();
    pool.dispose();
    expect(await pool.solid(bmp)).toBe("dropped");
  });
});
