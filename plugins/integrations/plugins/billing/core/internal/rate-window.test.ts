import { describe, expect, test } from "bun:test";
import { createRateWindow } from "./rate-window";

describe("createRateWindow", () => {
  test("a charge stays in the window for windowSeconds, then leaves it", () => {
    const w = createRateWindow({ windowSeconds: 60 });
    expect(w.add(0, 10, undefined)).toBe(10);
    expect(w.add(30_000, 5, undefined)).toBe(15);
    expect(w.total(59_999)).toBe(15);
    expect(w.total(60_000)).toBe(5);
    expect(w.total(90_000)).toBe(0);
  });

  test("roomAt: now when it fits, else when enough of the oldest leave", () => {
    const w = createRateWindow({ windowSeconds: 60 });
    w.add(0, 40, undefined);
    w.add(10_000, 40, undefined);
    expect(w.roomAt(20_000, 20, 100)).toBe(20_000);
    expect(w.roomAt(20_000, 30, 100)).toBe(60_000);
    expect(w.roomAt(20_000, 90, 100)).toBe(70_000);
    expect(() => w.roomAt(20_000, 101, 100)).toThrow(/never fit/);
  });

  test("a filter counts only the charges it keeps (a tier's own share)", () => {
    const w = createRateWindow<"a" | "b">({ windowSeconds: 60 });
    w.add(0, 50, "a");
    w.add(1_000, 30, "b");
    expect(w.total(2_000, (t) => t === "b")).toBe(30);
    // b's own cap of 40: 30 + 20 fits only once b's charge leaves.
    expect(w.roomAt(2_000, 20, 40, (t) => t === "b")).toBe(61_000);
    expect(w.charges(2_000).map((c) => c.tag)).toEqual(["a", "b"]);
  });
});
