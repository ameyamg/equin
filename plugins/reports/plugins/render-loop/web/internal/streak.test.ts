import { describe, expect, it } from "bun:test";
import { nextStreakStart } from "./streak";

describe("nextStreakStart", () => {
  it("starts a streak when the rate crosses the threshold", () => {
    expect(nextStreakStart(null, false, true, 10)).toBe(10);
    expect(nextStreakStart(null, true, true, 10)).toBe(10);
  });
  it("keeps the start while the rate never fell below", () => {
    expect(nextStreakStart(5, true, true, 10)).toBe(5);
  });
  it("restarts when the rate was below at the delivery's first record", () => {
    // A stale streak and one burst that crosses the threshold on its own.
    expect(nextStreakStart(5, false, true, 1e8)).toBe(1e8);
  });
  it("ends when the rate is below after the delivery", () => {
    expect(nextStreakStart(5, true, false, 10)).toBeNull();
    expect(nextStreakStart(null, false, false, 10)).toBeNull();
  });
});
