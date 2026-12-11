import { describe, expect, test } from "bun:test";
import { roundIdKind } from "./id-kinds";
import {
  MAX_STEP,
  isReady,
  nextMemory,
  nextStep,
  restLabel,
  restMs,
  type Memory,
} from "./scheduler";

const DAY = 24 * 60 * 60 * 1000;
const at = new Date("2026-12-11T10:00:00Z");
const r1 = roundIdKind.mint();
const r0 = roundIdKind.mint();
const days = (m: Memory) => (m.restUntil!.getTime() - at.getTime()) / DAY;
const mem = (step: number): Memory => ({
  step,
  restUntil: new Date(at.getTime() - DAY),
  lastAnswer: "right",
  lastAnsweredAt: new Date(at.getTime() - 2 * DAY),
  lastMissedRoundId: r0,
});

describe("rest ladder", () => {
  test("1 day, 3 days, 1 week, 3 weeks, 2 months, 6 months", () => {
    expect([1, 2, 3, 4, 5, 6].map((s) => restMs(s) / DAY)).toEqual([
      1, 3, 7, 21, 60, 180,
    ]);
    expect(restMs(0) / DAY).toBe(1);
    expect(() => restMs(7)).toThrow();
  });
});

describe("nextMemory", () => {
  const ev = (answer: "wrong" | "right" | "far", missedThisRound = false) => ({
    answer,
    missedThisRound,
    roundId: r1,
    at,
  });

  test("right first try climbs one step and rests for it", () => {
    const first = nextMemory(null, ev("right"));
    expect(first.step).toBe(1);
    expect(days(first)).toBe(1);
    const third = nextMemory(mem(2), ev("right"));
    expect(third.step).toBe(3);
    expect(days(third)).toBe(7);
    expect(third.lastMissedRoundId).toBe(r0);
  });

  test("right first try at the top stays at the top", () => {
    const top = nextMemory(mem(MAX_STEP), ev("right"));
    expect(top.step).toBe(MAX_STEP);
    expect(days(top)).toBe(180);
  });

  test("wrong: step 0, no rest, missed in this round", () => {
    const m = nextMemory(mem(4), ev("wrong"));
    expect(m).toMatchObject({ step: 0, restUntil: null, lastAnswer: "wrong" });
    expect(m.lastMissedRoundId).toBe(r1);
    expect(isReady(m, at)).toBe(true);
  });

  test("right after a miss rests until tomorrow at step 0", () => {
    const m = nextMemory(nextMemory(mem(4), ev("wrong")), ev("right", true));
    expect(m.step).toBe(0);
    expect(days(m)).toBe(1);
    expect(m.lastMissedRoundId).toBe(r1);
    expect(isReady(m, at)).toBe(false);
  });

  test("not soon climbs three steps, capped", () => {
    const fresh = nextMemory(null, ev("far"));
    expect(fresh.step).toBe(3);
    expect(days(fresh)).toBe(7);
    expect(nextMemory(mem(2), ev("far")).step).toBe(5);
    const capped = nextMemory(mem(5), ev("far"));
    expect(capped.step).toBe(MAX_STEP);
    expect(days(capped)).toBe(180);
  });

  test("not soon after a miss counts as right after a miss", () => {
    const m = nextMemory(mem(0), ev("far", true));
    expect(m.step).toBe(0);
    expect(days(m)).toBe(1);
  });
});

describe("what an answer will do", () => {
  test("nextStep agrees with nextMemory", () => {
    for (const step of [null, 0, 1, 3, 6])
      for (const answer of ["wrong", "right", "far"] as const)
        for (const missedThisRound of [false, true]) {
          const next = nextStep(step, { answer, missedThisRound });
          const m = nextMemory(step === null ? null : mem(step), {
            answer,
            missedThisRound,
            roundId: r1,
            at,
          });
          expect(next.step).toBe(m.step);
          expect(next.restMs).toBe(
            m.restUntil === null ? null : m.restUntil.getTime() - at.getTime(),
          );
        }
  });
  test("rests in words", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(restLabel)).toEqual([
      "until tomorrow",
      "1 day",
      "3 days",
      "1 week",
      "3 weeks",
      "2 months",
      "6 months",
    ]);
  });
});
