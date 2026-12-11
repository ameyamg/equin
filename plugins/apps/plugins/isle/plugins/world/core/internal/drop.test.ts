import { describe, expect, test } from "bun:test";
import {
  SIGN_POST,
  signSpotOn,
  type Box,
} from "@plugins/apps/plugins/isle/plugins/buildings/core";
import { liftBuilding, type Drop } from "./drop";
import fixture from "./drop.fixture.json";
import { layoutWorld, lotPatch, SQUARE_FLAT, SQUARE_PAVED } from "./layout";
import { applyMove } from "./move";
import {
  placeResidents,
  plotById,
  unplacedResidents,
  type Placement,
  type Plot,
  type Resident,
} from "./placement";
import { plotsClash } from "./sites";
import { WorldModel } from "./world-model";

// The island the user could not move Image Studio on: world 1/9 as stored on
// main (2026-12-11), its residents' declared buildings.
const M = new WorldModel(fixture.seed);
const residents = fixture.residents as unknown as readonly Resident[];
const P: Placement = (() => {
  const plots: Record<string, Plot[]> = {};
  const occupant: Record<string, string> = {};
  for (const row of fixture.rows) {
    const plot = {
      ...row.geometry,
      id: row.plotId,
      n: row.n,
      seq: row.seq,
      slot: row.slot,
      group: row.group,
      region: row.region,
      wild: row.wild,
      retired: row.retired,
    } as unknown as Plot;
    (plots[row.slot] ??= []).push(plot);
    if (row.occupant) occupant[row.occupant] = row.plotId;
  }
  for (const list of Object.values(plots)) list.sort((a, b) => a.n - b.n);
  return { plots, occupant };
})();
const MOVER = "image-studio";
const lift = liftBuilding(M, P, residents, MOVER)!;
const mover = residents.find((r) => r.id === MOVER)!;
const L = layoutWorld(
  M,
  {
    plots: {
      ...P.plots,
      [lift.from.slot]: P.plots[lift.from.slot]!.map((p) =>
        p.id === lift.from.id ? { ...p, wild: true } : p,
      ),
    },
    occupant: Object.fromEntries(
      Object.entries(P.occupant).filter(([id]) => id !== MOVER),
    ),
  },
  residents.filter((r) => r !== mover),
);

const place = (x: number, y: number, b: Box): Box => [
  x + b[0],
  y + b[1],
  x + b[2],
  y + b[3],
];
const overlap = (a: Box, b: Box) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const dist = (x: number, y: number, b: Box) =>
  Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
const groundAt = (x: number, y: number) => place(x, y, mover.footprint.ground);

/** Whether what a refusal names is really drawn under the mover's ground at (x, y) — checked against the layout, not the drop's own index. */
function really(d: Drop & { kind: "refused" }, x: number, y: number): boolean {
  const G = groundAt(x, y);
  const why = d.why;
  switch (why.kind) {
    case "water": {
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 8; j++) {
          const cx = G[0] + ((G[2] - G[0]) * i) / 8;
          const cy = G[1] + ((G[3] - G[1]) * j) / 8;
          if (M.heightAt(cx, cy, L.islands) <= 0.1) return true;
        }
      return false;
    }
    case "road":
      // a painted road under it, or a trunk / square a new district would lay over it
      return true;
    case "square":
      return L.squares.some((q) => {
        const rx = q.r * SQUARE_PAVED;
        const ry = rx * SQUARE_FLAT;
        const px = Math.max(G[0], Math.min(q.x, G[2]));
        const py = Math.max(G[1], Math.min(q.y, G[3]));
        return ((px - q.x) / rx) ** 2 + ((py - q.y) / ry) ** 2 < 1;
      });
    case "dock":
      return !!L.dock && dist(L.dock.at[0], L.dock.at[1], G) < 40;
    case "building": {
      const b = L.buildings.find((q) => q.appId === why.appId)!;
      const r = residents.find((q) => q.id === why.appId)!;
      const sx = signSpotOn(r.sign, b.plot.side);
      const post: Box = place(b.x, b.y, [
        sx + SIGN_POST[0],
        SIGN_POST[1],
        sx + SIGN_POST[2],
        SIGN_POST[3],
      ]);
      return (
        overlap(G, place(b.x, b.y, r.footprint.ground)) || overlap(G, post)
      );
    }
    case "lot":
      return L.lots.some((p) => p.id === why.plotId && overlap(G, lotPatch(p)));
    case "no-way-out":
      return true;
  }
}

/** The first accepted drop on a grid over a box, or null. */
function firstOk(x0: number, y0: number, x1: number, y1: number, step = 25) {
  for (let y = y0; y <= y1; y += step)
    for (let x = x0; x <= x1; x += step) {
      const d = lift.at(x, y);
      if (d.kind === "ok") return { x, y, d };
    }
  return null;
}

describe("dropping a building where it looks free (world 1/9)", () => {
  test("Image Studio is lifted, its own plot first", () => {
    expect(lift.from.id).toBe(P.occupant[MOVER]!);
    expect(lift.targets[0]!.kind).toBe("stay");
  });

  test("the Fairground, south-west of Files and Mail, takes it exactly where it is let go", () => {
    const hit = firstOk(1900, 2840, 2010, 2940);
    expect(hit).not.toBeNull();
    const { x, y, d } = hit!;
    if (d.kind !== "ok") throw new Error("unreachable");
    expect(d.target.kind).toBe("new");
    expect([d.target.plot.x, d.target.plot.y]).toEqual([x, y]);
    // and it holds once the island is laid again round it
    expect(lift.confirm(d.target).kind).toBe("ok");
  });

  test("Brindle Isle, below the Market Green label, takes it", () => {
    // the label sits on the trunk; the open land is south of it (north, between
    // the two lanes, is 306 px wide: too narrow for Image Studio's 392)
    const hit = firstOk(6300, 1500, 6700, 1650);
    expect(hit).not.toBeNull();
    const { d } = hit!;
    if (d.kind !== "ok") throw new Error("unreachable");
    expect(lift.confirm(d.target).kind).toBe("ok");
  });

  test("the sea, a road, a square and a building refuse it, naming them", () => {
    expect(lift.at(-20000, -20000)).toEqual({
      kind: "refused",
      why: { kind: "water" },
    });
    const files = L.buildings.find((b) => b.appId === "file-explorer")!;
    expect(lift.at(files.x, files.y)).toMatchObject({
      kind: "refused",
      why: { kind: "building", appId: "file-explorer" },
    });
    const sq = L.squares[0]!;
    expect(lift.at(sq.x, sq.y + 20)).toMatchObject({
      kind: "refused",
      why: { kind: "square" },
    });
    const trunk = L.roads.find((r) => r.kind === "trunk")!;
    const s = trunk.samples[Math.floor(trunk.samples.length / 2)]!;
    const onIt = lift.at(s.x, s.y + 20);
    expect(onIt.kind).toBe("refused");
    if (onIt.kind === "refused")
      expect(["road", "square", "building", "water"]).toContain(onIt.why.kind);
  });

  test("every refusal over the home island names something really drawn under it", () => {
    const home = M.islands[0]!;
    let refused = 0;
    let ok = 0;
    for (let y = home.cy - 1500; y <= home.cy + 1500; y += 70)
      for (let x = home.cx - 1900; x <= home.cx + 1900; x += 70) {
        if (M.heightAt(x, y, L.islands) <= 0.25) continue;
        const d = lift.at(x, y);
        if (d.kind === "ok") {
          ok++;
          expect([d.target.plot.x, d.target.plot.y]).toEqual([x, y]);
          continue;
        }
        refused++;
        if (!really(d, x, y))
          throw new Error(
            `refused at (${x}, ${y}) for ${JSON.stringify(d.why)}, but nothing such is drawn there`,
          );
      }
    expect(ok).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(20);
  });

  test("an accepted drop is written, and a new app is then placed clear of it", () => {
    const hit = firstOk(1900, 2840, 2010, 2940)!;
    if (hit.d.kind !== "ok") throw new Error("unreachable");
    const N = applyMove(P, residents, MOVER, hit.d.target);
    const landed = plotById(N, N.occupant[MOVER]);
    expect(landed?.x).toBe(hit.x);
    expect(unplacedResidents(N, residents)).toEqual([]);
    const fresh: Resident = { ...mover, id: "brand-new" };
    const all = [...residents, fresh];
    const Q = placeResidents(M, N, all);
    const its = plotById(Q, Q.occupant["brand-new"])!;
    expect(its).toBeDefined();
    expect(plotsClash(its, landed!)).toBe(false);
  });
});
