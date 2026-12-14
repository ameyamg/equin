// A page that unloads before its lists settle must still leave its page load:
// it is the only trace a tab reloading faster than it loads leaves.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Interaction } from "../../core";
import {
  cutActiveInteraction,
  startInteractionTracking,
  type NotReady,
} from "../internal/interaction-tracker";
import { userWaitDuring } from "@plugins/debug/plugins/slow-ops/plugins/sink/core";
import { __resetUserWaits } from "@plugins/debug/plugins/slow-ops/plugins/sink/core/testing";
import type { PageShown } from "@plugins/primitives/plugins/perfs/plugins/boot-trace/web";

let pending = 1;
let forcedTotal = 0;
vi.mock(
  "@plugins/network/plugins/live/plugins/live-state/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    pendingMountSnapshot: () => ({
      pending,
      startedTotal: 3,
      pendingKeys: ["tasks"],
      lastReleasedKey: null,
      forcedTotal,
    }),
    subscribePendingMounts: () => () => {},
  }),
);
vi.mock("@plugins/primitives/plugins/pane/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  currentRoutePath: () => "/demo/site/x;view.list=all~AAAA",
  peekRoutePattern: () => "/demo/site/:id",
}));
vi.mock(
  "@plugins/primitives/plugins/log-channels/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    clientLog: () => {},
  }),
);

// What boot-trace's page records say: shown from the navigation's start
// unless a test prerenders it.
let shown: PageShown = { kind: "shown", fromMs: 0 };
const shownListeners = new Set<() => void>();
vi.mock(
  "@plugins/primitives/plugins/perfs/plugins/boot-trace/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    readPageShown: () => shown,
    subscribePageShown: (fn: () => void) => {
      shownListeners.add(fn);
      return () => shownListeners.delete(fn);
    },
  }),
);
function setShown(next: PageShown): void {
  shown = next;
  for (const fn of [...shownListeners]) fn();
}

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  pending = 1;
  forcedTotal = 0;
  shown = { kind: "shown", fromMs: 0 };
  __resetUserWaits();
});

describe("cutActiveInteraction", () => {
  it("records an unsettled page load as censored", () => {
    const seen: Interaction[] = [];
    stop = startInteractionTracking((i) => seen.push(i));
    expect(seen).toEqual([]);
    cutActiveInteraction();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      kind: "page-load",
      route: "/demo/site/:id",
      placeKey: expect.stringMatching(/^[0-9a-f]{28}$/),
      censored: true,
    });
    // Once recorded, a second cut records nothing more.
    cutActiveInteraction();
    expect(seen).toHaveLength(1);
  });
});

// The tracker measures from `performance.now()`: fake it with the timers. The
// animation frame (a load ends one painted frame after its data) is faked too,
// so the frame fires on the fake clock (16 ms) whatever timer jsdom drives its
// own rendering loop with (setInterval up to 31.0, setTimeout from 31.2).
const FRAME_MS = 16;
const fakeClock = () =>
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "performance",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });

describe("ready budget", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const budget = (ms: number, late: NotReady[]) => ({
    budgetMs: () => ms,
    bootWaits: (atMs: number) => [`boot at ${atMs}`],
    onNotReady: (info: NotReady) => late.push(info),
  });

  it("names what a page load still waits for at its budget, once", () => {
    fakeClock();
    const late: NotReady[] = [];
    stop = startInteractionTracking(() => {}, budget(5000, late));
    vi.advanceTimersByTime(4999);
    expect(late).toEqual([]);
    // Armed a millisecond past the budget, never under it.
    vi.advanceTimersByTime(2);
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({
      route: "/demo/site/:id",
      budgetMs: 5000,
      waitingFor: ["tasks"],
    });
    vi.advanceTimersByTime(20_000);
    expect(late).toHaveLength(1);
  });

  it("says nothing for a page load that settled before its budget", () => {
    fakeClock();
    pending = 0;
    const late: NotReady[] = [];
    stop = startInteractionTracking(() => {}, budget(5000, late));
    vi.advanceTimersByTime(10_000);
    expect(late).toEqual([]);
  });

  it("tells a load quiet at its budget once it ends past it, with what answered last", () => {
    // A slow bundle: the tracker starts 6 s after navigation start, before
    // any read has mounted. The load is quiet at its (already past) budget,
    // so it is told when it ends — 6 s, past the budget.
    fakeClock();
    vi.advanceTimersByTime(6000);
    pending = 0;
    const late: NotReady[] = [];
    stop = startInteractionTracking(() => {}, budget(5000, late));
    vi.advanceTimersByTime(10);
    expect(late).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({
      done: true,
      budgetMs: 5000,
      waitingFor: ["boot at 5000"],
    });
    expect(late[0]!.elapsedMs).toBeGreaterThanOrEqual(6000);
  });

  it("names the boot, never the reads just asked, when the code ran past the budget", () => {
    // report-1796083685-zjz8y7: the page's code ran 9.1 s in, its reads were
    // asked at once and the budget check named them — though they answered
    // 37 ms later. At the budget the page was still booting.
    fakeClock();
    vi.advanceTimersByTime(9100);
    const late: NotReady[] = [];
    stop = startInteractionTracking(() => {}, budget(5000, late));
    vi.advanceTimersByTime(2);
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({
      done: false,
      budgetMs: 5000,
      waitingFor: ["boot at 5000"],
    });
  });

  it("a page load is a user wait: its report names it; a navigation opens none", () => {
    fakeClock();
    const late: NotReady[] = [];
    stop = startInteractionTracking(() => {}, budget(5000, late));
    const now = Date.now();
    const wait = userWaitDuring(now, now + 1);
    expect(wait?.kind).toBe("page-load");
    vi.advanceTimersByTime(5001);
    expect(late[0]?.wait.waitId).toBe(wait!.id);
    // A navigation cuts the load short (its wait ends) and opens no wait.
    window.dispatchEvent(new Event("shell:navigate"));
    expect(
      userWaitDuring(Date.now() + 1_000, Date.now() + 2_000),
    ).toBeUndefined();
  });

  it("a prerendered page's load starts when it is shown, and is told from then", () => {
    // Prerendered: the visitor asks for the page 30 s after it started
    // loading, and it is still waiting for its reads.
    fakeClock();
    const late: NotReady[] = [];
    const seen: Interaction[] = [];
    shown = { kind: "not-shown-yet" };
    stop = startInteractionTracking((i) => seen.push(i), budget(5000, late));
    vi.advanceTimersByTime(30_000);
    expect(late).toEqual([]);
    expect(seen).toEqual([]);
    setShown({ kind: "shown", fromMs: performance.now() });
    vi.advanceTimersByTime(4999);
    expect(late).toEqual([]);
    vi.advanceTimersByTime(2);
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ done: false, waitingFor: ["tasks"] });
    expect(late[0]!.elapsedMs).toBeLessThan(5100);
    cutActiveInteraction();
    expect(seen[0]).toMatchObject({ kind: "page-load", hidden: false });
    expect(seen[0]!.durationMs).toBeLessThan(5100);
  });

  it("a prerendered page ready when shown is a fast load", () => {
    fakeClock();
    pending = 0;
    const late: NotReady[] = [];
    const seen: Interaction[] = [];
    shown = { kind: "not-shown-yet" };
    stop = startInteractionTracking((i) => seen.push(i), budget(5000, late));
    vi.advanceTimersByTime(30_000);
    setShown({ kind: "shown", fromMs: performance.now() });
    vi.advanceTimersByTime(10_000);
    expect(late).toEqual([]);
    expect(seen).toHaveLength(1);
    // Ready when shown: its data was in, so the load is the one painted frame.
    expect(seen[0]!.durationMs).toBe(FRAME_MS);
  });

  it("a page the records say was hidden before the tracker ran is never told", () => {
    fakeClock();
    const late: NotReady[] = [];
    shown = { kind: "hidden", fromMs: 0, atMs: 0 };
    stop = startInteractionTracking(() => {}, budget(5000, late));
    vi.advanceTimersByTime(10_000);
    expect(late).toEqual([]);
  });

  it("a page holding a forced read is never told, records nothing, and its wait claims what it held", () => {
    // An automation script held a read loading (an armed force): the page
    // never settles, by the script's choice — nobody waited for it.
    fakeClock();
    forcedTotal = 1;
    const late: NotReady[] = [];
    const seen: Interaction[] = [];
    stop = startInteractionTracking((i) => seen.push(i), budget(5000, late));
    const now = Date.now();
    expect(userWaitDuring(now, now + 1)?.kind).toBe("page-load");
    vi.advanceTimersByTime(70_000);
    expect(late).toEqual([]);
    expect(seen).toEqual([]);
    // Ended, not cancelled: the per-op items held for it are stamped as its
    // evidence (`during`) instead of being released to file reports of their
    // own — and the end-to-end report they would back is never filed.
    const ended = userWaitDuring(now, now + 1);
    expect(ended?.kind).toBe("page-load");
    expect(ended?.open).toBe(false);
  });

  it("a read forced mid-load drops the load it ends", () => {
    fakeClock();
    const late: NotReady[] = [];
    const seen: Interaction[] = [];
    stop = startInteractionTracking((i) => seen.push(i), budget(5000, late));
    vi.advanceTimersByTime(1000);
    forcedTotal = 1;
    cutActiveInteraction();
    expect(seen).toEqual([]);
    expect(late).toEqual([]);
    // What it held is claimed, never released.
    const now = Date.now();
    expect(userWaitDuring(now - 1_500, now)?.open).toBe(false);
  });
});
