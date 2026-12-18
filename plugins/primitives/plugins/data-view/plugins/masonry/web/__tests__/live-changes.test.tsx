/**
 * The masonry drawing a list that changes while it is read — a newest-first
 * gallery taking new rows at its head, losing rows at the head and in the
 * middle — through the real body on a laid-out page (`mountPagedDataView`,
 * layout `placed`): every tile keeps its column, the reader stays on what
 * they were looking at, and new rows show at the top.
 *
 * Run: `./equin test plugins/primitives/plugins/data-view/plugins/masonry`.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, waitFor } from "@testing-library/react";
import type {
  DataViewPagePlaceholder,
  DataViewVisibleRows,
  FieldDef,
} from "@plugins/primitives/plugins/data-view/core";
import {
  consumerPaging,
  mountPagedDataView,
  type PagedDataView,
} from "@plugins/primitives/plugins/data-view/web/testing";
import { MasonryView } from "../components/masonry-view";

afterEach(cleanup);

interface Pic {
  id: string;
  w: number;
  h: number;
}

const FIELDS: FieldDef<Pic>[] = [
  {
    id: "name",
    label: "Name",
    type: "plain",
    value: (p) => p.id,
    primary: true,
  },
  { id: "w", label: "W", type: "number", value: (p) => p.w },
  { id: "h", label: "H", type: "number", value: (p) => p.h },
];

/** A picture of its own aspect, the same for the same id. */
const pic = (id: string): Pic => {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % 997;
  return { id, w: 100, h: 50 + (n % 7) * 30 };
};

/** A gallery over `ids`, re-read on every `set`. */
function gallery(ids: string[]) {
  let rows = ids.map(pic);
  let before: DataViewPagePlaceholder[] = [];
  const reports: DataViewVisibleRows[] = [];
  const dv = mountPagedDataView<Pic>({
    view: { type: "masonry", component: MasonryView },
    layout: { placed: { width: 800 } },
    bundle: () => ({
      fields: FIELDS,
      rows,
      rowKey: (p) => p.id,
      paging: consumerPaging<Pic>(before, [], reports),
      viewOptions: { masonry: { size: { width: "w", height: "h" } } },
    }),
  });
  return {
    dv,
    /** The rows are `next`, every one drawn (no page released). */
    set: (next: string[]) => {
      rows = next.map(pic);
      before = [];
      dv.rerender();
    },
    /** The first `count` rows released as one page above the rest. */
    release: (next: string[], count: number) => {
      rows = next.slice(count).map(pic);
      before = [{ key: "page-0", rows: count }];
      dv.rerender();
    },
    ready: () =>
      waitFor(() => expect(dv.drawnRows().length).toBeGreaterThan(0)),
  };
}

const idsOf = (from: number, to: number, prefix = "p") =>
  Array.from({ length: to - from }, (_, i) => `${prefix}${from + i}`);

/** Every drawn tile's screen top and column, by key. */
function snapshot(
  dv: PagedDataView,
): Map<string, { top: number; column: number }> {
  return new Map(dv.drawnRows().map((k) => [k, dv.layoutOf(k)]));
}

/** The first tile whose top is on screen (the viewport is 200 px tall). */
function readerTile(dv: PagedDataView): string {
  let best: [string, number] | null = null;
  for (const k of dv.drawnRows()) {
    const { top } = dv.layoutOf(k);
    if (top >= 0 && top < 200 && (best === null || top < best[1])) {
      best = [k, top];
    }
  }
  if (best === null) throw new Error("no tile on screen");
  return best[0];
}

/** Every tile drawn both times kept its column and moved by `shift`. */
function expectRigid(
  before: Map<string, { top: number; column: number }>,
  after: Map<string, { top: number; column: number }>,
  shift: number,
): void {
  let compared = 0;
  for (const [k, b] of before) {
    const a = after.get(k);
    if (a === undefined) continue;
    expect(a.column).toBe(b.column);
    expect(a.top).toBeCloseTo(b.top + shift, 6);
    compared++;
  }
  expect(compared).toBeGreaterThan(2);
}

describe.each([
  ["drawn whole", 40],
  ["windowed", 160],
])("masonry live changes (%s)", (_label, count) => {
  it("rows taken at the head show at the top, every tile in its column, nothing scrolled", async () => {
    const g = gallery(idsOf(0, count));
    await g.ready();
    const before = snapshot(g.dv);
    g.dv.clearScrollWrites();
    g.set([...idsOf(0, 2, "new"), ...idsOf(0, count)]);
    expect(g.dv.scrollWrites()).toBe(0);
    expect(g.dv.scrollTop()).toBe(0);
    const after = snapshot(g.dv);
    // The new tiles are drawn at the band's top, in two columns.
    const news = ["new0", "new1"].map((k) => after.get(k)!);
    expect(news.map((t) => t.top)).toEqual([0, 0]);
    const took = new Set(news.map((t) => t.column));
    expect(took.size).toBe(2);
    // The old ones keep their column; a column that took a new tile slid
    // down as one, the other stayed.
    const slide = new Map<number, number>();
    for (const [k, b] of before) {
      const a = after.get(k);
      if (a === undefined) continue;
      expect(a.column).toBe(b.column);
      const d = a.top - b.top;
      if (!slide.has(b.column)) slide.set(b.column, d);
      expect(d).toBe(slide.get(b.column));
      expect(d > 0).toBe(took.has(b.column));
    }
  });

  // The band scrolls nothing: it moves every tile the reader can see by one
  // and the same amount, and the scroll owner (every product scroller is
  // owned) scrolls by it, keeping the reader's tile by its key. The harness
  // scroller is a plain box, so these tests pin the band's half: one rigid
  // shift, no write. The owner's half is `e2e/live-inserts.ts` on the owned
  // `masonry/live` exhibit.
  it("rows taken at the head while the reader is below move every seen tile as one, scrolling nothing", async () => {
    const g = gallery(idsOf(0, count));
    await g.ready();
    g.dv.scrollTo(900);
    await g.dv.settle();
    const reader = readerTile(g.dv);
    const before = snapshot(g.dv);
    g.dv.clearScrollWrites();
    g.set([...idsOf(0, 3, "new"), ...idsOf(0, count)]);
    expect(g.dv.scrollWrites()).toBe(0);
    expect(g.dv.scrollTop()).toBe(900);
    const shift = g.dv.layoutOf(reader).top - before.get(reader)!.top;
    expect(shift).toBeGreaterThan(0);
    expectRigid(before, snapshot(g.dv), shift);
    // And again: a second batch shifts them as one too.
    const before2 = snapshot(g.dv);
    g.set([...idsOf(3, 5, "new"), ...idsOf(0, 3, "new"), ...idsOf(0, count)]);
    expect(g.dv.scrollWrites()).toBe(0);
    const shift2 = g.dv.layoutOf(reader).top - before2.get(reader)!.top;
    expectRigid(before2, snapshot(g.dv), shift2);
  });

  it("a row removed at the head closes its column up while the band's top shows", async () => {
    const g = gallery(idsOf(0, count));
    await g.ready();
    const before = snapshot(g.dv);
    const gone = before.get("p0")!;
    g.dv.clearScrollWrites();
    g.set(idsOf(1, count));
    expect(g.dv.scrollWrites()).toBe(0);
    const after = snapshot(g.dv);
    const lifted: number[] = [];
    for (const [k, a] of after) {
      const b = before.get(k);
      if (b === undefined) continue;
      expect(a.column).toBe(b.column);
      if (b.column === gone.column) lifted.push(b.top - a.top);
      else expect(a.top).toBe(b.top);
    }
    // Its column slid up, as one.
    expect(lifted.length).toBeGreaterThan(0);
    expect(new Set(lifted).size).toBe(1);
    expect(lifted[0]).toBeGreaterThan(0);
  });

  it("a row removed at the head while the reader is below moves nothing on screen", async () => {
    const g = gallery(idsOf(0, count));
    await g.ready();
    g.dv.scrollTo(900);
    await g.dv.settle();
    const before = snapshot(g.dv);
    g.set(idsOf(1, count));
    const after = snapshot(g.dv);
    let compared = 0;
    for (const [k, a] of after) {
      const b = before.get(k);
      if (b === undefined) continue;
      const height = parseFloat(g.dv.element(k).style.height);
      // Every tile reaching onto the screen, straddling its top edge too.
      if (b.top + height <= 0 || b.top >= 200) continue;
      expect(a).toEqual(b);
      compared++;
    }
    expect(compared).toBeGreaterThan(2);
  });

  it("a page released after rows were taken at the head moves every seen tile as one, and lands back", async () => {
    const g = gallery(idsOf(0, count));
    await g.ready();
    g.dv.scrollTo(1500);
    await g.dv.settle();
    const ids = [...idsOf(0, 5, "new"), ...idsOf(0, count)];
    g.set(ids);
    const reader = readerTile(g.dv);
    const at = snapshot(g.dv);
    // The head page (the new rows and a few more) is released above. Once
    // edits broke the row order, the placeholder is sized from its rows'
    // advances (masonry CLAUDE.md, "Tops are NOT in row order"), so the tiles
    // may move — as one, for the owner to scroll by.
    g.dv.clearScrollWrites();
    g.release(ids, 9);
    expect(g.dv.placeholders().map((p) => p.key)).toEqual(["page-0"]);
    expect(g.dv.scrollWrites()).toBe(0);
    const released = snapshot(g.dv);
    expectRigid(at, released, released.get(reader)!.top - at.get(reader)!.top);
    // And lands back where it was.
    g.set(ids);
    expect(g.dv.scrollWrites()).toBe(0);
    expectRigid(at, snapshot(g.dv), 0);
  });

  it("a row removed in the middle, on screen, closes only its own column under it", async () => {
    const g = gallery(idsOf(0, count));
    await g.ready();
    g.dv.scrollTo(900);
    await g.dv.settle();
    const before = snapshot(g.dv);
    // A tile on screen, below the reader's line.
    const victim = [...before].find(([, b]) => b.top > 40 && b.top < 200)![0];
    const v = before.get(victim)!;
    g.dv.clearScrollWrites();
    g.set(idsOf(0, count).filter((k) => k !== victim));
    expect(g.dv.scrollWrites()).toBe(0);
    const after = snapshot(g.dv);
    expect(after.has(victim)).toBe(false);
    for (const [k, a] of after) {
      const b = before.get(k);
      if (b === undefined) continue;
      expect(a.column).toBe(b.column);
      if (b.column !== v.column || b.top < v.top) expect(a.top).toBe(b.top);
      else expect(a.top).toBeLessThan(b.top);
    }
  });
});
