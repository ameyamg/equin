import { describe, expect, it } from "bun:test";
import {
  clampZoom,
  gapOf,
  layoutMasonry,
  masonryGeometry,
  masonryWindow,
  seedAfter,
  seedsAt,
  stageOf,
  tileSpan,
} from "./layout";

const aspects = (n: number, seed = 7): number[] => {
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return 0.5 + (s / 2 ** 31) * 1.5;
  });
};

describe("masonry geometry", () => {
  it("fits as many columns of at least the zoom as the width holds, stretched to fill it", () => {
    const g = masonryGeometry(1000, 230);
    // gap at 230 is 8: (1000 + 8) / (230 + 8) = 4.2 → 4 columns.
    expect(g.gap).toBe(8);
    expect(g.columns).toBe(4);
    expect(g.columnWidth * 4 + g.gap * 3).toBeCloseTo(1000);
    expect(g.columnWidth).toBeGreaterThanOrEqual(230);
  });

  it("never fewer than one column, even narrower than the zoom", () => {
    const g = masonryGeometry(50, 480);
    expect(g.columns).toBe(1);
    expect(g.columnWidth).toBe(50);
  });

  it("names the stage by the zoom: full, dense below 150, a contact sheet below 100", () => {
    expect(stageOf(230)).toBe("full");
    expect(stageOf(149)).toBe("dense");
    expect(stageOf(99)).toBe("sheet");
    expect(gapOf(80)).toBe(1);
    expect(gapOf(120)).toBe(3);
    expect(gapOf(480)).toBe(14);
  });

  it("clamps a zoom to its bounds", () => {
    expect(clampZoom(10)).toBe(70);
    expect(clampZoom(9999)).toBe(480);
    expect(clampZoom(Number.NaN)).toBe(230);
  });
});

describe("layoutMasonry", () => {
  it("places each tile in the shortest column, leftmost on a tie", () => {
    const g = masonryGeometry(310, 150); // 2 columns of 152, gap 6
    const l = layoutMasonry([1, 2, 1, 1], g);
    expect([...l.column]).toEqual([0, 1, 0, 1]);
    expect(l.top[2]).toBeCloseTo(g.columnWidth + g.gap);
    const span = tileSpan(l, 1);
    expect(span.left).toBe(Math.round(g.columnWidth + g.gap));
    expect(span.left - Math.round(g.columnWidth)).toBe(g.gap);
  });

  it("tops never decrease in tile order", () => {
    const l = layoutMasonry(aspects(500), masonryGeometry(1200, 200));
    for (let i = 1; i < l.top.length; i++) {
      expect(l.top[i]!).toBeGreaterThanOrEqual(l.top[i - 1]!);
    }
  });

  it("draws square tiles when dense and on a contact sheet", () => {
    const g = masonryGeometry(800, 90);
    const l = layoutMasonry([0.5, 3, 2], g);
    const side = Math.round(g.columnWidth);
    expect([...l.height]).toEqual([side, side, side]);
  });

  it("is as tall as its tallest column, without a trailing gap", () => {
    const g = masonryGeometry(100, 100); // 1 column
    const l = layoutMasonry([1, 1], g);
    expect(l.totalHeight).toBeCloseTo(g.columnWidth * 2 + g.gap);
  });
});

describe("masonryWindow", () => {
  it("draws exactly the tiles that reach into the window", () => {
    const l = layoutMasonry(aspects(2000), masonryGeometry(1200, 180));
    const from = 5000;
    const to = 5800;
    const { start, end } = masonryWindow(l, from, to);
    for (let i = 0; i < l.top.length; i++) {
      const reaches = l.top[i]! < to && l.top[i]! + l.height[i]! > from;
      if (reaches) {
        expect(i).toBeGreaterThanOrEqual(start);
        expect(i).toBeLessThan(end);
      }
    }
    // Bounded by the window, not the band.
    expect(end - start).toBeLessThan(120);
  });
});

describe("seedAfter", () => {
  it("keeps every survivor in its column and place once the head is released", () => {
    const g = masonryGeometry(1000, 200);
    const all = aspects(300);
    const full = layoutMasonry(all, g);
    const first = 37;
    const seed = seedAfter(full, first);
    expect(seed).not.toBeNull();
    for (const b of seed!) expect(b).toBeGreaterThanOrEqual(0);
    const rest = layoutMasonry(all.slice(first), g, seed);
    const shift = full.top[first]!;
    for (let i = 0; i < rest.top.length; i++) {
      expect(rest.column[i]).toBe(full.column[first + i]!);
      expect(rest.top[i]!).toBeCloseTo(full.top[first + i]! - shift);
    }
    // And a second release continues from the seeded layout.
    const seed2 = seedAfter(rest, 20);
    const rest2 = layoutMasonry(all.slice(first + 20), g, seed2);
    const shift2 = full.top[first + 20]!;
    for (let i = 0; i < rest2.top.length; i++) {
      expect(rest2.top[i]!).toBeCloseTo(full.top[first + 20 + i]! - shift2);
    }
  });

  it("continues a band whose head is a tile released earlier (a later page landing back first)", () => {
    const g = masonryGeometry(1000, 200);
    const all = aspects(120);
    const full = layoutMasonry(all, g);
    // Pages A (0–19) and B (20–39) released: B's head seed is kept as it leaves.
    const kept = seedsAt(full, [0, 20]).get(20)!;
    expect(kept).toEqual(seedAfter(full, 20)!);
    // B lands first: the band starts at its head, A still above.
    const landed = layoutMasonry(all.slice(20), g, kept);
    for (let i = 0; i < landed.top.length; i++) {
      expect(landed.column[i]).toBe(full.column[20 + i]!);
      expect(landed.top[i]).toBe(full.top[20 + i]! - full.top[20]!);
    }
  });

  it("is null for a band starting at its head", () => {
    const l = layoutMasonry(aspects(10), masonryGeometry(1000, 200));
    expect(seedAfter(l, 0)).toBeNull();
  });
});
