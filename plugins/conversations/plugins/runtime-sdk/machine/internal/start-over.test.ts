import { describe, expect, test } from "bun:test";
import { previousLaunchStartedFresh, setAsideHolds } from "./start-over";

const SESSION = "edca4c2c-81d7-4790-8eb7-385897c35cda";

describe("previousLaunchStartedFresh", () => {
  test("the previous launch started this session fresh", () => {
    expect(
      previousLaunchStartedFresh(
        { resume: null, fork: false, sessionId: SESSION },
        SESSION,
      ),
    ).toBe(true);
  });

  test("no previous launch: never", () => {
    expect(previousLaunchStartedFresh(null, SESSION)).toBe(false);
  });

  test("the previous launch resumed it: its transcript held a conversation", () => {
    expect(
      previousLaunchStartedFresh(
        { resume: SESSION, fork: false, sessionId: SESSION },
        SESSION,
      ),
    ).toBe(false);
  });

  test("the previous launch started another session", () => {
    expect(
      previousLaunchStartedFresh(
        { resume: null, fork: false, sessionId: "other" },
        SESSION,
      ),
    ).toBe(false);
  });

  test("a fork is never a fresh start of its own id", () => {
    expect(
      previousLaunchStartedFresh(
        { resume: "source", fork: true, sessionId: SESSION },
        SESSION,
      ),
    ).toBe(false);
  });
});

describe("setAsideHolds", () => {
  const copy = `taken-back.${SESSION}.2000.jsonl`;

  test("a copy set aside since the last launch", () => {
    expect(setAsideHolds(["events.jsonl", copy], SESSION, 1000)).toBe(true);
    expect(setAsideHolds([copy], SESSION, null)).toBe(true);
  });

  test("a copy older than the last launch: that launch started it over", () => {
    expect(setAsideHolds([copy], SESSION, 3000)).toBe(false);
  });

  test("none, or another session's", () => {
    expect(setAsideHolds(["events.jsonl", "launch.json"], SESSION, 1000)).toBe(
      false,
    );
    expect(setAsideHolds(["taken-back.other.2000.jsonl"], SESSION, 1000)).toBe(
      false,
    );
  });
});
