import { describe, expect, it } from "bun:test";
import { nearestInDirection } from "./nearest";
import type { Rect } from "./types";

const box = (x: number, y: number, w = 100, h = 100): Rect => ({ x, y, w, h });

/** A 3-column grid of 100px tiles with 10px gaps; `n` tiles. */
function grid(n: number, top = 0): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (let i = 0; i < n; i++)
    out.set(`t${i}`, box((i % 3) * 110, top + Math.floor(i / 3) * 110));
  return out;
}

describe("nearestInDirection", () => {
  it("moves to the tile right below / above / beside in a uniform grid", () => {
    const g = grid(9);
    expect(nearestInDirection(g, "t1", "down")).toBe("t4");
    expect(nearestInDirection(g, "t4", "up")).toBe("t1");
    expect(nearestInDirection(g, "t4", "right")).toBe("t5");
    expect(nearestInDirection(g, "t4", "left")).toBe("t3");
  });

  it("answers null at an edge", () => {
    const g = grid(9);
    expect(nearestInDirection(g, "t1", "up")).toBeNull();
    expect(nearestInDirection(g, "t8", "down")).toBeNull();
    expect(nearestInDirection(g, "t3", "left")).toBeNull();
    expect(nearestInDirection(g, "missing", "down")).toBeNull();
  });

  it("goes to the closest tile of a short last row", () => {
    const g = grid(4);
    expect(nearestInDirection(g, "t2", "down")).toBe("t3");
  });

  it("does not skip a short last row for the next section's column", () => {
    const g = grid(4);
    // A section below, starting past the short row.
    g.set("s0", box(0, 400));
    g.set("s2", box(220, 400));
    expect(nearestInDirection(g, "t2", "down")).toBe("t3");
  });

  it("follows a masonry column whatever the heights", () => {
    const m = new Map<string, Rect>([
      ["a0", box(0, 0, 100, 150)],
      ["b0", box(110, 0, 100, 60)],
      ["b1", box(110, 70, 100, 200)],
      ["a1", box(0, 160, 100, 100)],
    ]);
    // b1 starts earlier, but a1 is the next tile of a0's column.
    expect(nearestInDirection(m, "a0", "down")).toBe("a1");
    expect(nearestInDirection(m, "b0", "down")).toBe("b1");
    expect(nearestInDirection(m, "a1", "up")).toBe("a0");
  });

  it("never takes a tile beside a tall one for the one below it", () => {
    const m = new Map<string, Rect>([
      ["tall", box(0, 0, 100, 250)],
      ["r0", box(110, 0)],
      ["r1", box(110, 110)],
      ["under", box(0, 260)],
    ]);
    // r1 starts higher than `under`, but sits beside `tall`, not below it.
    expect(nearestInDirection(m, "tall", "down")).toBe("under");
    expect(nearestInDirection(m, "r1", "left")).toBe("tall");
    expect(nearestInDirection(m, "under", "up")).toBe("tall");
  });
});
