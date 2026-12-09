import { describe, expect, test } from "bun:test";
import {
  coastOffset,
  dragZoomLevels,
  isSecondTap,
  releaseVelocity,
} from "./one-finger-zoom";

describe("isSecondTap", () => {
  const first = { at: 1000, x: 100, y: 100 };
  test("a press soon after and near a tap is its second tap", () => {
    expect(isSecondTap(first, { at: 1200, x: 110, y: 105 })).toBe(true);
  });
  test("too late, too far, or no tap before: not a second tap", () => {
    expect(isSecondTap(first, { at: 1400, x: 100, y: 100 })).toBe(false);
    expect(isSecondTap(first, { at: 1100, x: 160, y: 100 })).toBe(false);
    expect(isSecondTap(null, { at: 1100, x: 100, y: 100 })).toBe(false);
  });
});

describe("dragZoomLevels", () => {
  test("a wobble within the slop does not zoom", () => {
    expect(dragZoomLevels(4)).toBe(0);
    expect(dragZoomLevels(-6)).toBe(0);
  });
  test("down zooms in, up zooms out, continuously past the slop", () => {
    expect(dragZoomLevels(126)).toBeCloseTo(1);
    expect(dragZoomLevels(-126)).toBeCloseTo(-1);
    expect(dragZoomLevels(7)).toBeGreaterThan(0);
  });
});

describe("releaseVelocity", () => {
  test("the speed over the drag's last 80 ms, in levels/ms", () => {
    const samples = [
      { at: 0, zoom: 10 },
      { at: 100, zoom: 10.1 },
      { at: 150, zoom: 10.2 },
      { at: 180, zoom: 10.4 },
    ];
    expect(releaseVelocity(samples, 180)).toBeCloseTo(0.3 / 80);
  });
  test("a finger held still before lifting does not coast", () => {
    const samples = [
      { at: 0, zoom: 10 },
      { at: 50, zoom: 11 },
    ];
    expect(releaseVelocity(samples, 400)).toBe(0);
  });
  test("too slow does not coast; a spike is capped", () => {
    expect(
      releaseVelocity(
        [
          { at: 0, zoom: 10 },
          { at: 50, zoom: 10.01 },
        ],
        50,
      ),
    ).toBe(0);
    expect(
      releaseVelocity(
        [
          { at: 0, zoom: 10 },
          { at: 10, zoom: 9 },
        ],
        10,
      ),
    ).toBeCloseTo(-0.012);
  });
});

describe("coastOffset", () => {
  test("starts at the release speed and tends to v·τ", () => {
    expect(coastOffset(0.004, 1)).toBeCloseTo(0.004, 4);
    expect(coastOffset(0.004, 5000)).toBeCloseTo(1.2);
    expect(coastOffset(-0.004, 5000)).toBeCloseTo(-1.2);
  });
});
