import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { report } from "./report";

/**
 * A script that never calls `finish()` still ends with its report's verdict:
 * the drained event loop (`beforeExit`) finishes it. arrow-keys.ts printed
 * FAIL lines and exited 0 because nothing did.
 */

// The mocked exit returns, so finish() runs on past it: only the first exit
// of a run is its verdict.
const exits: number[] = [];
const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
  exits.push(code ?? 0);
  return undefined as never;
}) as typeof process.exit);
const logSpy = spyOn(console, "log").mockImplementation(() => {});

afterEach(() => {
  exits.length = 0;
});

afterAll(() => {
  exitSpy.mockRestore();
  logSpy.mockRestore();
});

/** What the runtime does when the script's last await settles. */
async function drain(): Promise<void> {
  process.emit("beforeExit", 0);
  // finish() awaits the registered teardown before it exits.
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("a report the script never finished", () => {
  test("fails the run when a check failed", async () => {
    const r = report();
    r.ok("passes", true);
    r.ok("fails", false, "detail");
    await drain();
    expect(exits[0]).toBe(1);
  });

  test("passes the run when every check passed", async () => {
    const r = report();
    r.ok("passes", true);
    await drain();
    expect(exits[0]).toBe(0);
  });

  test("counts every open report, not only the newest", async () => {
    const first = report();
    first.ok("fails in the first report", false);
    const second = report();
    second.ok("passes in the second", true);
    await drain();
    expect(exits[0]).toBe(1);
  });

  test("finish() counts the other open reports too", async () => {
    const first = report();
    first.fail("fails in the first report");
    const second = report();
    second.ok("passes", true);
    await second.finish();
    expect(exits[0]).toBe(1);
    // Nothing left open for the drain to finish again.
    const after = exits.length;
    await drain();
    expect(exits.length).toBe(after);
  });
});
