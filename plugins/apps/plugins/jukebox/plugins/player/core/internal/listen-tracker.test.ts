import { describe, expect, test } from "bun:test";
import { ListenTracker, type ListenClock } from "./listen-tracker";

function fakeClock() {
  let t = 0;
  let timer: { fn: () => void; at: number } | null = null;
  const clock: ListenClock = {
    now: () => t,
    setTimeout: (fn, ms) => {
      timer = { fn, at: t + ms };
      return timer;
    },
    clearTimeout: (h) => {
      if (h === timer) timer = null;
    },
  };
  const advance = (ms: number) => {
    t += ms;
    if (timer !== null && timer.at <= t) {
      const { fn } = timer;
      timer = null;
      fn();
    }
  };
  return { clock, advance };
}

function setup() {
  const { clock, advance } = fakeClock();
  const listens: [string, string][] = [];
  const tracker = new ListenTracker(clock);
  tracker.setRecorder((id, kind) => listens.push([id, kind]));
  return { tracker, advance, listens };
}

describe("ListenTracker", () => {
  test("a song heard for 30 s is a play, recorded once", () => {
    const { tracker, advance, listens } = setup();
    tracker.enter(1, "a");
    tracker.playing(240);
    advance(29_000);
    expect(listens).toEqual([]);
    advance(1_000);
    expect(listens).toEqual([["a", "play"]]);
    tracker.leave();
    expect(listens).toEqual([["a", "play"]]);
  });

  test("heard time adds up across pauses", () => {
    const { tracker, advance, listens } = setup();
    tracker.enter(1, "a");
    tracker.playing(240);
    advance(20_000);
    tracker.stopped();
    advance(60_000);
    expect(listens).toEqual([]);
    tracker.playing(240);
    advance(10_000);
    expect(listens).toEqual([["a", "play"]]);
  });

  test("left before 30 s: a skip; never started: nothing", () => {
    const { tracker, advance, listens } = setup();
    tracker.enter(1, "a");
    tracker.playing(240);
    advance(5_000);
    tracker.enter(2, "b");
    tracker.enter(3, "c");
    expect(listens).toEqual([["a", "skip"]]);
  });

  test("a short video counts at half its length, or at its end", () => {
    const { tracker, advance, listens } = setup();
    tracker.enter(1, "a");
    tracker.playing(20);
    advance(10_000);
    expect(listens).toEqual([["a", "play"]]);
    tracker.enter(2, "b");
    tracker.playing(null);
    advance(3_000);
    tracker.ended();
    expect(listens).toEqual([
      ["a", "play"],
      ["b", "play"],
    ]);
  });

  test("a refused video records nothing", () => {
    const { tracker, listens } = setup();
    tracker.enter(1, "a");
    tracker.playing(240);
    tracker.refused();
    tracker.leave();
    expect(listens).toEqual([]);
  });
});
