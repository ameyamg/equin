import { describe, expect, test } from "bun:test";
import { INTERRUPTING_SLEEP_MS, interruptionOf } from "./turn";

describe("interruptionOf", () => {
  test("a turn the machine slept through was cut by the sleep", () => {
    expect(interruptionOf(786_573, { retryingUnanswered: false })).toBe(
      "machine-slept",
    );
    // The sleep explains the unanswered retries that follow it.
    expect(
      interruptionOf(INTERRUPTING_SLEEP_MS, { retryingUnanswered: true }),
    ).toBe("machine-slept");
  });

  test("a nap shorter than the floor is no evidence: a battery nap of a few seconds", () => {
    expect(interruptionOf(4_000, { retryingUnanswered: false })).toBeNull();
    expect(interruptionOf(4_000, { retryingUnanswered: true })).toBe(
      "api-unreachable",
    );
  });

  test("awake, retrying a request no HTTP answer came back for: the API was unreachable", () => {
    expect(interruptionOf(0, { retryingUnanswered: true })).toBe(
      "api-unreachable",
    );
    expect(interruptionOf(null, { retryingUnanswered: true })).toBe(
      "api-unreachable",
    );
  });

  test("awake and not retrying: no interruption — the failure is Claude Code's or the model's", () => {
    expect(interruptionOf(0, { retryingUnanswered: false })).toBeNull();
    // Off darwin the sleep clock cannot tell; that is not a sleep.
    expect(interruptionOf(null, { retryingUnanswered: false })).toBeNull();
  });
});
