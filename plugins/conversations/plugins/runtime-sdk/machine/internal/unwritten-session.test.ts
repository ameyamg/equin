import { describe, expect, test } from "bun:test";
import { previousLaunchStartedFresh } from "./unwritten-session";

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
