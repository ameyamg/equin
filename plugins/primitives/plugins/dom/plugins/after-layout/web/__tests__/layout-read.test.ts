import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { afterLayout, layoutRead } from "../internal/after-layout";
import { manualPhase, MAX_PASSES } from "../testing";

/**
 * Every queued read is settled — run, or dropped by a phase that gave up on a
 * loop — and a `layoutRead` handle reflects it: never `queued` for a read that
 * will never run, so its next `queue()` always queues (task-1797581097-hmd0wf:
 * a caller's own "queued" flag outlived a dropped read and its owner never
 * queued again).
 */
let manual: ReturnType<typeof manualPhase>;
beforeEach(() => {
  manual = manualPhase();
});
afterEach(() => {
  manual.restore();
  document.body.replaceChildren();
});

/** A phase where a read re-queues itself until the guard drops what is
 * queued; `atLast` runs in the last pass that still runs. */
function loopingPhase(atLast: () => void): void {
  let pass = 0;
  const loop = (): void => {
    pass++;
    if (pass === MAX_PASSES) atLast();
    afterLayout(loop);
  };
  afterLayout(loop);
  expect(manual.runPhase).toThrow(/after 50 passes .*still queued, dropped/);
}

describe("layoutRead", () => {
  it("queues at most once, and is writing between its read and its write", () => {
    const seen: string[] = [];
    let runs = 0;
    const r = layoutRead(() => {
      runs++;
      seen.push(r.state);
      return () => seen.push(r.state);
    });
    expect(r.state).toBe("idle");
    r.queue();
    r.queue();
    expect(r.state).toBe("queued");
    manual.runPhase();
    expect(runs).toBe(1);
    expect(seen).toEqual(["writing", "writing"]);
    expect(r.state).toBe("idle");
  });

  it("queued from its own read, runs again in the next pass", () => {
    let runs = 0;
    const r = layoutRead(() => {
      runs++;
      if (runs < 3) r.queue();
    });
    r.queue();
    manual.runPhase();
    expect(runs).toBe(3);
  });

  it("dropped by a looping phase, it is idle and queues again", () => {
    let runs = 0;
    const r = layoutRead(() => {
      runs++;
    });
    loopingPhase(() => r.queue());
    expect(runs).toBe(0);
    expect(r.state).toBe("idle");
    r.queue();
    expect(r.state).toBe("queued");
    manual.runPhase();
    expect(runs).toBe(1);
  });

  it("cancelled, it does not run and queues again", () => {
    let runs = 0;
    const r = layoutRead(() => {
      runs++;
    });
    r.queue();
    r.cancel();
    expect(r.state).toBe("idle");
    manual.runPhase();
    expect(runs).toBe(0);
    r.queue();
    manual.runPhase();
    expect(runs).toBe(1);
  });

  it("a read that throws neither ends the drain nor strands what it queued", () => {
    let later = 0;
    const r = layoutRead(() => {
      later++;
    });
    afterLayout(() => {
      r.queue();
      throw new Error("boom");
    });
    expect(manual.runPhase).toThrow("boom");
    expect(later).toBe(1);
    expect(r.state).toBe("idle");
  });
});
