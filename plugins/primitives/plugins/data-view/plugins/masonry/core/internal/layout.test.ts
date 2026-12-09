import { describe, expect, it } from "bun:test";
import {
  clampZoom,
  gapOf,
  layoutMasonry,
  masonryGeometry,
  masonryWindow,
  type MasonryLayout,
  type MasonryPlacement,
  placeMasonry,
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

/** Every tile `masonryWindow(l, from, to)` must draw is in its range. */
function expectWindowCovers(l: MasonryLayout, from: number, to: number) {
  const { start, end } = masonryWindow(l, from, to);
  const drawn = new Set<number>();
  for (let k = start; k < end; k++) drawn.add(l.byTop[k]!);
  for (let i = 0; i < l.top.length; i++) {
    const reaches = l.top[i]! < to && l.top[i]! + l.height[i]! > from;
    if (reaches) expect(drawn.has(i)).toBe(true);
  }
  return end - start;
}

describe("masonryWindow", () => {
  it("draws exactly the tiles that reach into the window", () => {
    const l = layoutMasonry(aspects(2000), masonryGeometry(1200, 180));
    // Bounded by the window, not the band.
    expect(expectWindowCovers(l, 5000, 5800)).toBeLessThan(120);
  });

  it("cuts a band whose tops are not in tile order (rows taken at the head)", () => {
    const g = masonryGeometry(1200, 180);
    const all = aspects(600, 3);
    const keys = all.map((_, i) => `k${i}`);
    let p = placeMasonry(null, keys.slice(200), all.slice(200), g, NO_READER);
    // 200 rows arrive at the head, a few at a time, while the reader is below.
    for (let at = 200; at > 0; at -= 7) {
      const from = Math.max(0, at - 7);
      p = placeMasonry(p, keys.slice(from), all.slice(from), g, {
        reader: 3000,
        releasedAbove: false,
        releasing: false,
      });
    }
    const l = p.layout;
    let ordered = true;
    for (let i = 1; i < l.top.length; i++)
      if (l.top[i]! < l.top[i - 1]!) ordered = false;
    expect(ordered).toBe(false);
    for (const from of [0, 1234, 5000, 9000]) {
      expect(expectWindowCovers(l, from, from + 800)).toBeLessThan(120);
    }
  });
});

const NO_READER = {
  reader: null,
  releasedAbove: false,
  releasing: false,
} as const;
const G = masonryGeometry(1000, 200); // 4 columns
const keysOf = (n: number, prefix = "r") =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`);

/** Each tile's box by key, in band px. */
function boxes(p: MasonryPlacement) {
  const out = new Map<
    string,
    { column: number; top: number; height: number }
  >();
  p.keys.forEach((k, i) =>
    out.set(k, {
      column: p.layout.column[i]!,
      top: p.layout.top[i]!,
      height: p.layout.height[i]!,
    }),
  );
  return out;
}

/** The band's invariants: each column a gapless stack of its tiles in row
 *  order, the band's top at 0, its height its lowest bottom. */
function expectSound(p: MasonryPlacement) {
  const l = p.layout;
  const { gap, columns } = l.geometry;
  let min = Infinity;
  let max = 0;
  for (let c = 0; c < columns; c++) {
    let prev: number | null = null;
    for (let i = 0; i < l.top.length; i++) {
      if (l.column[i] !== c) continue;
      if (prev !== null) {
        expect(l.top[i]).toBe(l.top[prev]! + l.height[prev]! + gap);
      }
      prev = i;
    }
  }
  for (let i = 0; i < l.top.length; i++) {
    min = Math.min(min, l.top[i]!);
    max = Math.max(max, l.top[i]! + l.height[i]!);
  }
  if (l.top.length > 0) expect(min).toBe(0);
  expect(l.totalHeight).toBe(max);
}

/**
 * The tiles the reader sees did not move on screen: every tile `before` drew
 * reaching below `reader` (and still drawn) keeps its column and is at the
 * same place once the band is scrolled by `moved`.
 */
function expectReaderKept(
  before: MasonryPlacement,
  after: MasonryPlacement,
  reader: number,
) {
  const a = boxes(after);
  let checked = 0;
  for (const [k, b] of boxes(before)) {
    const now = a.get(k);
    if (now === undefined || b.top + b.height <= reader) continue;
    expect(now.column).toBe(b.column);
    expect(now.top - after.moved).toBe(b.top);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
}

describe("placeMasonry", () => {
  const all = aspects(200, 11);
  const keys = keysOf(200);

  it("lays out from scratch like layoutMasonry", () => {
    const p = placeMasonry(null, keys, all, G, NO_READER);
    const l = layoutMasonry(all, G);
    expect([...p.layout.column]).toEqual([...l.column]);
    expect([...p.layout.top]).toEqual([...l.top]);
    expect(p.moved).toBe(0);
  });

  it("takes rows at the head at the top, each column sliding down by its own (band top on screen)", () => {
    const p0 = placeMasonry(null, keys.slice(3), all.slice(3), G, NO_READER);
    const p1 = placeMasonry(p0, keys, all, G, {
      reader: 0,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    expect(p1.moved).toBe(0);
    const b0 = boxes(p0);
    const b1 = boxes(p1);
    // Each old tile keeps its column; a column slides as one, by the height
    // of the new tiles it took (none: it stays).
    const slide = new Map<number, number>();
    for (const [k, b] of b0) {
      const a1 = b1.get(k)!;
      expect(a1.column).toBe(b.column);
      const d = a1.top - b.top;
      if (!slide.has(b.column)) slide.set(b.column, d);
      expect(d).toBe(slide.get(b.column)!);
    }
    for (let c = 0; c < G.columns; c++) {
      const took = ["r0", "r1", "r2"]
        .map((k) => b1.get(k)!)
        .filter((t) => t.column === c)
        .reduce((sum, t) => sum + t.height + G.gap, 0);
      expect(slide.get(c)!).toBe(took);
    }
    // The top is flush: every column starts at the band's top.
    const firsts = new Array<number>(G.columns).fill(Infinity);
    for (const [, t] of b1)
      firsts[t.column] = Math.min(firsts[t.column]!, t.top);
    expect(firsts).toEqual(new Array(G.columns).fill(0));
  });

  it("takes rows at the head with the reader below: nothing the reader sees moves", () => {
    const p0 = placeMasonry(null, keys.slice(5), all.slice(5), G, NO_READER);
    const p1 = placeMasonry(p0, keys, all, G, {
      reader: 1500,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    expect(p1.moved).toBeGreaterThan(0);
    expectReaderKept(p0, p1, 1500);
  });

  it("fills a gap at the top before any column grows (reader below)", () => {
    const sq = new Array(12).fill(1);
    const k = keysOf(12);
    const p0 = placeMasonry(null, k.slice(8), sq.slice(8), G, NO_READER);
    // One square at a time, newest first: the first takes the leftmost column,
    // each next the leftmost of those still lower.
    let p = p0;
    for (let at = 7; at >= 4; at--) {
      // The reader below the band: each stacks up into the room left.
      p = placeMasonry(p, k.slice(at), sq.slice(at), G, {
        reader: 5000,
        releasedAbove: false,
        releasing: false,
      });
      expectSound(p);
    }
    const b = boxes(p);
    expect([4, 5, 6, 7].map((i) => b.get(`r${i}`)!.column).sort()).toEqual([
      0, 1, 2, 3,
    ]);
    // Flush again: every column starts at the band's top.
    for (const i of [4, 5, 6, 7]) expect(b.get(`r${i}`)!.top).toBe(0);
    // A batch of four at once reads left to right, newest first.
    const p2 = placeMasonry(p, k, sq, G, {
      reader: 0,
      releasedAbove: false,
      releasing: false,
    });
    const b2 = boxes(p2);
    expect([0, 1, 2, 3].map((i) => b2.get(`r${i}`)!.column)).toEqual([
      0, 1, 2, 3,
    ]);
    expect([0, 1, 2, 3].map((i) => b2.get(`r${i}`)!.top)).toEqual([0, 0, 0, 0]);
  });

  it("takes rows one at a time at the top into the shortest column, so the columns stay even", () => {
    const sq = new Array(40).fill(1);
    const k = keysOf(40);
    // Uneven columns: 2 tall tiles then squares.
    const asp = [3, 3, ...sq.slice(2)];
    let p = placeMasonry(null, k.slice(30), asp.slice(30), G, NO_READER);
    const heights = () => {
      const h = new Array<number>(G.columns).fill(0);
      const l = p.layout;
      for (let i = 0; i < l.top.length; i++) {
        h[l.column[i]!] = Math.max(h[l.column[i]!]!, l.top[i]! + l.height[i]!);
      }
      return h;
    };
    for (let at = 29; at >= 0; at--) {
      p = placeMasonry(p, k.slice(at), asp.slice(at), G, {
        reader: 0,
        releasedAbove: false,
        releasing: false,
      });
      expectSound(p);
    }
    // Thirty one-at-a-time inserts at the top spread over every column: the
    // columns' heights differ by at most one tile (plus the tallest tile).
    const h = heights();
    const side = Math.round(G.columnWidth);
    expect(Math.max(...h) - Math.min(...h)).toBeLessThanOrEqual(
      side * 3 + G.gap,
    );
    const counts = new Array<number>(G.columns).fill(0);
    for (let i = 0; i < 30; i++) {
      const c = p.layout.column[i]!;
      counts[c] = counts[c]! + 1;
    }
    expect(Math.min(...counts)).toBeGreaterThan(4);
  });

  it("closes the hole of a row removed at the head (band top on screen)", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const p1 = placeMasonry(p0, keys.slice(1), all.slice(1), G, {
      reader: 0,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    const b0 = boxes(p0);
    const b1 = boxes(p1);
    const gone = b0.get("r0")!;
    for (const [k, b] of b1) {
      const was = b0.get(k)!;
      expect(b.column).toBe(was.column);
      // Its column slides up by the removed tile; the others stay.
      expect(b.top).toBe(
        was.column === gone.column ? was.top - gone.height - G.gap : was.top,
      );
    }
    expect(p1.moved).toBe(0);
  });

  it("a row removed at the head with the reader below moves nothing the reader sees", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const p1 = placeMasonry(p0, keys.slice(1), all.slice(1), G, {
      reader: 1200,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    expectReaderKept(p0, p1, 1200);
  });

  it("a row removed in view closes its own column below it, and nothing else", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const reader = 1200;
    // A tile well below the reader's line.
    const victim = keys.find((_, i) => p0.layout.top[i]! > reader + 300)!;
    const rest = keys.filter((k) => k !== victim);
    const restAspects = all.filter((_, i) => keys[i] !== victim);
    const p1 = placeMasonry(p0, rest, restAspects, G, {
      reader,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    expect(p1.moved).toBe(0);
    const b0 = boxes(p0);
    const v = b0.get(victim)!;
    for (const [k, b] of boxes(p1)) {
      const was = b0.get(k)!;
      expect(b.column).toBe(was.column);
      const under = was.column === v.column && was.top > v.top;
      expect(b.top).toBe(under ? was.top - v.height - G.gap : was.top);
    }
  });

  it("a row removed above the reader closes from above: what the reader sees stays", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const reader = 2000;
    const victim = keys[20]!;
    expect(p0.layout.top[20]! + p0.layout.height[20]!).toBeLessThan(reader);
    const p1 = placeMasonry(
      p0,
      keys.filter((k) => k !== victim),
      all.filter((_, i) => i !== 20),
      G,
      { reader, releasedAbove: false, releasing: false },
    );
    expectSound(p1);
    expectReaderKept(p0, p1, reader);
  });

  it("a band entirely above the reader (a later section) scrolls by its whole change of height", () => {
    const p0 = placeMasonry(
      null,
      keys.slice(0, 40),
      all.slice(0, 40),
      G,
      NO_READER,
    );
    const reader = p0.layout.totalHeight + 500;
    const opts = { reader, releasedAbove: false, releasing: false };
    // Rows at its tail: the band grows at its bottom, above the reader.
    const p1 = placeMasonry(p0, keys.slice(0, 48), all.slice(0, 48), G, opts);
    expectSound(p1);
    expect(p1.moved).toBe(p1.layout.totalHeight - p0.layout.totalHeight);
    expect(p1.moved).toBeGreaterThan(0);
    // Rows at its head and a row removed: the same, whatever the edit.
    const p2 = placeMasonry(p0, keys.slice(2, 40), all.slice(2, 40), G, opts);
    expect(p2.moved).toBe(p2.layout.totalHeight - p0.layout.totalHeight);
    const p3 = placeMasonry(
      p0,
      [...keys.slice(200 - 3), ...keys.slice(0, 40)],
      [...all.slice(200 - 3), ...all.slice(0, 40)],
      G,
      opts,
    );
    expect(p3.moved).toBe(p3.layout.totalHeight - p0.layout.totalHeight);
  });

  it("at the top, a change that takes no row at the head moves no other column; rows at the head close the top", () => {
    const p0 = placeMasonry(
      null,
      keys.slice(1, 60),
      all.slice(1, 60),
      G,
      NO_READER,
    );
    // One row at the head while the reader is below: it stacks up onto one
    // column, the others are left with room at their top.
    const p1 = placeMasonry(p0, keys.slice(0, 60), all.slice(0, 60), G, {
      reader: 5000,
      releasedAbove: false,
      releasing: false,
    });
    const b1 = boxes(p1);
    const tops = new Array<number>(G.columns).fill(Infinity);
    for (const [, t] of b1) tops[t.column] = Math.min(tops[t.column]!, t.top);
    expect(Math.max(...tops)).toBeGreaterThan(0);
    const atTop = { reader: 0, releasedAbove: false, releasing: false };
    // At the top, the last row removed: only its own column's tail changes.
    const p2 = placeMasonry(p1, keys.slice(0, 59), all.slice(0, 59), G, atTop);
    expectSound(p2);
    expect(p2.moved).toBe(0);
    for (const [k, t] of boxes(p2)) expect(t).toEqual(b1.get(k)!);
    // At the top, a row new at the head: the reader watches it arrive, every
    // column closes up to the band's top (each sliding as one), so the room
    // left at the top is gone.
    const p3 = placeMasonry(
      p2,
      [keys[199]!, ...keys.slice(0, 59)],
      [all[199]!, ...all.slice(0, 59)],
      G,
      atTop,
    );
    expectSound(p3);
    expect(p3.moved).toBe(0);
    const b3 = boxes(p3);
    const slide = new Map<number, number>();
    for (const [k, t] of boxes(p2)) {
      const now = b3.get(k)!;
      expect(now.column).toBe(t.column);
      if (!slide.has(t.column)) slide.set(t.column, now.top - t.top);
      expect(now.top - t.top).toBe(slide.get(t.column)!);
    }
    const firsts = new Array<number>(G.columns).fill(Infinity);
    for (const [, t] of b3)
      firsts[t.column] = Math.min(firsts[t.column]!, t.top);
    expect(firsts).toEqual(new Array(G.columns).fill(0));
  });

  it("appends rows at the tail as shortest-column placement does", () => {
    const p0 = placeMasonry(
      null,
      keys.slice(0, 120),
      all.slice(0, 120),
      G,
      NO_READER,
    );
    const p1 = placeMasonry(p0, keys, all, G, {
      reader: 900,
      releasedAbove: false,
      releasing: false,
    });
    const l = layoutMasonry(all, G);
    expect([...p1.layout.column]).toEqual([...l.column]);
    expect([...p1.layout.top]).toEqual([...l.top]);
    expect(p1.moved).toBe(0);
  });

  it("a page released above moves nothing, and lands back where it was", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const released = { reader: 3000, releasedAbove: true, releasing: false };
    const p1 = placeMasonry(p0, keys.slice(40), all.slice(40), G, {
      ...released,
      releasing: true,
    });
    expect(p1.moved).toBe(0);
    const shift = p0.layout.top[40]!;
    const b0 = boxes(p0);
    for (const [k, b] of boxes(p1)) {
      expect(b.column).toBe(b0.get(k)!.column);
      expect(b.top).toBe(b0.get(k)!.top - shift);
    }
    // A later page lands back first (an earlier one still released), then
    // the first: every tile is back where it was.
    const p2 = placeMasonry(p1, keys.slice(20), all.slice(20), G, released);
    expect(p2.moved).toBe(0);
    for (const [k, b] of boxes(p2)) {
      expect(b.top).toBe(b0.get(k)!.top - p0.layout.top[20]!);
    }
    const p3 = placeMasonry(p2, keys, all, G, {
      reader: 3000,
      releasedAbove: false,
      releasing: false,
    });
    expect(p3.moved).toBe(0);
    expect([...p3.layout.top]).toEqual([...p0.layout.top]);
    expect([...p3.layout.column]).toEqual([...p0.layout.column]);
  });

  it("a page landing back stacks against the drawn tiles, never moves them, even with room left in its column", () => {
    // Two columns; c is tall, so the line can cross where it was.
    const G2 = masonryGeometry(407, 200);
    const ks = "abcdefghijkl".split("");
    const asp = new Map(ks.map((k) => [k, k === "c" ? 3 : 1]));
    const place = (
      p: MasonryPlacement | null,
      rows: string[],
      reader: number | null,
      releasedAbove: boolean,
      releasing: boolean,
    ) =>
      placeMasonry(
        p,
        rows,
        rows.map((k) => asp.get(k)!),
        G2,
        { reader, releasedAbove, releasing },
      );
    let p = place(null, ks, null, false, false);
    p = place(p, ks.slice(3), 500, true, true); // a, b, c released
    expect(p.released.size).toBe(3);
    // g, its column's first drawn tile, removed with the reader below it:
    // the room it leaves is at the column's top, under the released page.
    p = place(
      p,
      ks.slice(3).filter((k) => k !== "g"),
      1100 - p.origin,
      true,
      false,
    );
    const drawn = new Map(p.keys.map((k, i) => [k, p.at[i]!]));
    // The page lands with the reader's line across where c was.
    const q = place(
      p,
      ks.filter((k) => k !== "g"),
      600 - p.origin,
      false,
      false,
    );
    expectSound(q);
    expect(q.moved).toBe(0);
    q.keys.forEach((k, i) => {
      if (drawn.has(k)) expect(q.at[i]).toBe(drawn.get(k));
    });
  });

  it("a released row coming back in the middle (its sort value changed) is a row new there, not a page landing", () => {
    const k = keysOf(60);
    const a = aspects(60, 5);
    const opts = (reader: number, releasing: boolean) => ({
      reader,
      releasedAbove: true,
      releasing,
    });
    const p0 = placeMasonry(null, k, a, G, NO_READER);
    const p1 = placeMasonry(p0, k.slice(6), a.slice(6), G, opts(900, true));
    expect(p1.released.size).toBe(6);
    // r2 comes back after r30, while r0–r5's page stays released.
    const rows = [...k.slice(6, 31), k[2]!, ...k.slice(31)];
    const asp = [...a.slice(6, 31), a[2]!, ...a.slice(31)];
    const reader = 900;
    const p2 = placeMasonry(p1, rows, asp, G, opts(reader, false));
    expectSound(p2);
    // Held tiles under the line stay put, but the column r2 joined below it.
    const r2 = boxes(p2).get(k[2]!)!;
    const b1 = boxes(p1);
    const b2 = boxes(p2);
    let checked = 0;
    for (const [key, t] of b1) {
      const now = b2.get(key)!;
      if (t.top + t.height <= reader) continue;
      expect(now.column).toBe(t.column);
      if (t.column === r2.column && t.top >= r2.top - p2.moved) continue;
      expect(now.top - p2.moved).toBe(t.top);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("a row removed at the head while pages stand released is a removal, not a release", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const p1 = placeMasonry(p0, keys.slice(8), all.slice(8), G, {
      reader: 3000,
      releasedAbove: true,
      releasing: true,
    });
    // The first loaded row is deleted, scrolled past; the placeholders above
    // did not grow.
    const head = boxes(p1).get(keys[8]!)!;
    const reader = head.top + head.height + 5;
    const p2 = placeMasonry(p1, keys.slice(9), all.slice(9), G, {
      reader,
      releasedAbove: true,
      releasing: false,
    });
    expectSound(p2);
    expect(p2.released.has(keys[8]!)).toBe(false);
    expectReaderKept(p1, p2, reader);
  });

  it("a row new between held rows does not push down a tile the reader's line crosses", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const reader = 100;
    // The new row lands in a column whose first tile the line crosses.
    const withNew = [keys[0]!, "NEW", ...keys.slice(1)];
    const aspectsNew = [all[0]!, 1, ...all.slice(1)];
    const p1 = placeMasonry(p0, withNew, aspectsNew, G, {
      reader,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    expectReaderKept(p0, p1, reader);
  });

  it("a row moved to a new place is taken out and put back; the others stay", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const reader = 2000;
    // r150 (below the reader) moves to the front, as a re-sorted row does.
    const moved = [keys[150]!, ...keys.filter((k) => k !== keys[150])];
    const movedAspects = [all[150]!, ...all.filter((_, i) => i !== 150)];
    const p1 = placeMasonry(p0, moved, movedAspects, G, {
      reader,
      releasedAbove: false,
      releasing: false,
    });
    expectSound(p1);
    // Its old place closes in its own column; every other tile at or below
    // the line outside that column keeps its place on screen.
    const b0 = boxes(p0);
    const b1 = boxes(p1);
    const gone = b0.get(keys[150]!)!;
    for (const [k, b] of b0) {
      if (k === keys[150] || b.top + b.height <= reader) continue;
      if (b.column === gone.column && b.top > gone.top) continue;
      expect(b1.get(k)!.column).toBe(b.column);
      expect(b1.get(k)!.top - p1.moved).toBe(b.top);
    }
  });

  it("rows reordered as a whole (a new sort) are laid out from scratch", () => {
    const p0 = placeMasonry(null, keys, all, G, NO_READER);
    const rk = [...keys].reverse();
    const ra = [...all].reverse();
    const p1 = placeMasonry(p0, rk, ra, G, {
      reader: 300,
      releasedAbove: false,
      releasing: false,
    });
    const l = placeMasonry(null, rk, ra, G, NO_READER).layout;
    expect([...p1.layout.top]).toEqual([...l.top]);
    expect([...p1.layout.column]).toEqual([...l.column]);
    expect(p1.moved).toBe(0);
  });

  it("stays sound through any sequence of inserts, removals, moves and resizes", () => {
    let s = 99;
    const rand = () => {
      s = (s * 1103515245 + 12345) % 2 ** 31;
      return s / 2 ** 31;
    };
    let ks = keysOf(80);
    const aspect = new Map(ks.map((k, i) => [k, all[i]!]));
    let next = 0;
    let p = placeMasonry(
      null,
      ks,
      ks.map((k) => aspect.get(k)!),
      G,
      NO_READER,
    );
    for (let step = 0; step < 400; step++) {
      let aboveRemoval: string | null = null;
      const r = rand();
      const at = Math.floor(rand() * ks.length);
      if (r < 0.35) {
        const fresh = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => {
          const k = `n${next++}`;
          aspect.set(k, 0.4 + rand() * 2);
          return k;
        });
        ks = [...fresh, ...ks];
      } else if (r < 0.5) {
        const k = `n${next++}`;
        aspect.set(k, 0.4 + rand() * 2);
        ks = [...ks.slice(0, at), k, ...ks.slice(at)];
      } else if (r < 0.65) {
        const k = `n${next++}`;
        aspect.set(k, 0.4 + rand() * 2);
        ks = [...ks, k];
      } else if (r < 0.72) {
        // A row moves (its sort value changed).
        const k = ks[at]!;
        const rest = ks.filter((x) => x !== k);
        const to = Math.floor(rand() * (rest.length + 1));
        ks = [...rest.slice(0, to), k, ...rest.slice(to)];
      } else if (r < 0.78) {
        // A row's picture changes size.
        aspect.set(ks[at]!, 0.4 + rand() * 2);
      } else if (ks.length > 1) {
        const gone = ks[at]!;
        ks = ks.filter((_, i) => i !== at);
        // Removed entirely above the reader's line: nothing it sees moves.
        if (rand() < 0.5) aboveRemoval = gone;
      }
      let reader = rand() < 0.3 ? 0 : rand() * p.layout.totalHeight;
      if (aboveRemoval !== null) {
        const b = boxes(p).get(aboveRemoval)!;
        reader = b.top + b.height + 1 + rand() * 300;
      }
      const q = placeMasonry(
        p,
        ks,
        ks.map((k) => aspect.get(k)!),
        G,
        {
          reader,
          releasedAbove: false,
          releasing: false,
        },
      );
      expectSound(q);
      // A tile keeps its column for as long as it is drawn (a moved row is
      // taken out and put back).
      const qb = boxes(q);
      if (r >= 0.65 && r < 0.72) {
        // nothing: the moved row may change column
      } else {
        for (const [k, b] of boxes(p)) {
          const now = qb.get(k);
          if (now !== undefined) expect(now.column).toBe(b.column);
        }
      }
      if (aboveRemoval !== null && reader < p.layout.totalHeight - 400) {
        expectReaderKept(p, q, reader);
      }
      // Rows taken at the head with the reader below, and rows at the tail,
      // move nothing it sees.
      if (
        (r < 0.35 || (r >= 0.5 && r < 0.65)) &&
        reader > 0 &&
        reader < p.layout.totalHeight - 400
      ) {
        expectReaderKept(p, q, reader);
      }
      p = q;
    }
  });
});
