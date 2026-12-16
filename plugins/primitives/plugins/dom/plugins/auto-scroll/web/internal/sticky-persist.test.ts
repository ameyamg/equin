import { describe, expect, test } from "bun:test";
import {
  resolveRestore,
  sentinelObserverOptions,
  type PersistedMode,
} from "./sticky-persist";

describe("sentinelObserverOptions", () => {
  // rootMargin is "top right bottom left".
  const parse = (threshold: number) =>
    sentinelObserverOptions(threshold).rootMargin.split(" ");

  test("carries the pin threshold as bottom rootMargin", () => {
    expect(parse(50)[2]).toBe("50px");
    expect(parse(32)[2]).toBe("32px");
    expect(sentinelObserverOptions(50).threshold).toBe(0);
  });

  test("never grows the root upward — only the bottom edge is the pin distance", () => {
    expect(parse(50)[0]).toBe("0px");
  });

  test("widens left and right so horizontal scroll can never drop the sentinel", () => {
    const [, right, , left] = parse(50);
    expect(Number.parseInt(right!, 10)).toBeGreaterThan(100_000);
    expect(left).toBe(right);
  });

  test("clamps a negative threshold rather than emitting invalid rootMargin", () => {
    expect(parse(-10)[2]).toBe("0px");
  });
});

describe("resolveRestore", () => {
  const el = {} as HTMLElement;
  const found = () => el;
  const gone = () => null;
  const savedAnchor: PersistedMode = { kind: "anchored", key: "tool:abc" };

  test("nothing saved is `none`", () => {
    expect(resolveRestore(null, found)).toEqual({ kind: "none" });
  });

  test("a saved following mode restores following", () => {
    expect(resolveRestore({ kind: "following" }, gone)).toEqual({
      kind: "following",
    });
  });

  test("a saved anchor that still exists resolves to the element", () => {
    expect(resolveRestore(savedAnchor, found)).toEqual({
      kind: "anchored",
      el,
    });
  });

  test("a saved anchor carries its offset into the row", () => {
    expect(resolveRestore({ ...savedAnchor, offset: -320 }, found)).toEqual({
      kind: "anchored",
      el,
      offset: -320,
    });
  });

  test("a saved anchor whose row is gone is `missing`, never `none`", () => {
    // Folding this into `none` would make a key-scheme regression across every
    // conversation look exactly like a first visit.
    expect(resolveRestore(savedAnchor, gone)).toEqual({
      kind: "missing",
      key: "tool:abc",
    });
  });
});
