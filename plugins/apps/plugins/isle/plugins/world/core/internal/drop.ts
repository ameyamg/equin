// Dropping a building by hand: it goes wherever it LOOKS like it can.
//
// Placing a new app is tidy (`sites.ts`: ground bands with a gap, margins off
// every road, district borders, no building hiding another's sign, spots only
// along the rows and gaps a district offers). A hand move answers only to what
// the island draws: the building's painted ground (its declared
// `footprint.ground`, which its footprint test keeps tight to its ink) may not
// cover the sea, a road or a square as painted, the dock, another building's
// painted ground or signpost, or an empty lot's fenced patch — and its door
// must have a way to a road. Nothing else refuses it: a refusal names
// something on screen (`DropRefusal` has no other spelling), and the drop lands
// exactly where it was let go.

import {
  SIGN_POST,
  signSpotOn,
  type Box,
} from "@plugins/apps/plugins/isle/plugins/buildings/core";
import { cellKey, cheapestWay, pathNet, STEP, type PathNet } from "./footpath";
import type { Pt } from "./geometry";
import {
  LANE_REACH,
  layoutWorld,
  lotPatch,
  SQUARE_FLAT,
  SQUARE_PAVED,
  type Layout,
  type Square,
} from "./layout";
import { applyMove, type MoveTarget } from "./move";
import {
  plotBoxes,
  plotById,
  type Placement,
  type Plot,
  type Resident,
} from "./placement";
import { ROAD_R, trunkOf } from "./roads";
import type { PlotBoxes } from "./sites";
import type { Island, Slot, WorldModel } from "./world-model";

/** Why a building cannot be dropped where it is held: always something drawn. */
export type DropRefusal =
  | { readonly kind: "water" }
  /** A road, lane, bridge or pier, at its painted width. */
  | { readonly kind: "road" }
  /** A square's paving. */
  | { readonly kind: "square" }
  | { readonly kind: "dock" }
  /** Another building's painted ground, or its signpost. */
  | { readonly kind: "building"; readonly appId: string }
  /** An empty lot's fenced patch (dropping on the lot itself takes it). */
  | { readonly kind: "lot"; readonly plotId: string }
  /** No way from its door to a road or a square. */
  | { readonly kind: "no-way-out" };

/** Where a drop lands, or why it cannot. */
export type Drop =
  | { readonly kind: "ok"; readonly target: MoveTarget }
  | { readonly kind: "refused"; readonly why: DropRefusal };

/** A building lifted off its plot: where it may go. */
export interface Lift {
  readonly appId: string;
  /** The plot it stands on. */
  readonly from: Plot;
  /** Existing plots it may go to, its own first: the empty lots it fits on, the buildings it can swap with. */
  readonly targets: readonly MoveTarget[];
  /**
   * A drop with the building's door at (x, y), judged by what the island draws
   * now — fast enough to ask as the pointer moves.
   */
  at(x: number, y: number): Drop;
  /**
   * `target` judged by the island as it will be drawn once the move is made
   * (its roads laid again round the building's new place). One layout: ask
   * once the pointer rests, and before writing.
   */
  confirm(target: MoveTarget): Drop;
}

/** How near (px) a dropped building may come to the home dock's root. */
const DOCK_CLEAR = 40;
/** How near (px) the plots of a district stand to make it count toward its square (`layoutWorld`). */
const SQUARE_NEAR = 560;
/** The grid (px) road samples are kept in. */
const CELL = 64;

const ok = (target: MoveTarget): Drop => ({ kind: "ok", target });
const no = (why: DropRefusal): Drop => ({ kind: "refused", why });

const at = (x: number, y: number, b: Box): Box => [
  x + b[0],
  y + b[1],
  x + b[2],
  y + b[3],
];
const overlap = (a: Box, b: Box) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** The distance from (x, y) to box b (0 inside it). */
const toBox = (x: number, y: number, b: Box) =>
  Math.hypot(
    x < b[0] ? b[0] - x : x > b[2] ? x - b[2] : 0,
    y < b[1] ? b[1] - y : y > b[3] ? y - b[3] : 0,
  );

/** Whether box b covers some of square q's paving (an ellipse, as `paintSquare` draws it). */
function onSquare(q: { x: number; y: number; r: number }, b: Box): boolean {
  const cx = Math.max(b[0], Math.min(b[2], q.x));
  const cy = Math.max(b[1], Math.min(b[3], q.y));
  return Math.hypot(cx - q.x, (cy - q.y) / SQUARE_FLAT) < q.r * SQUARE_PAVED;
}

/** Whether box b covers some of polyline `pts` drawn `r` px either side. */
function onLine(pts: readonly Pt[], r: number, b: Box): boolean {
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    const L = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(L / 6));
    for (let k = 0; k <= n; k++)
      if (toBox(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, b) < r)
        return true;
  }
  return false;
}

/** What a building's ground covers, door at (0, 0): its declared painted base. */
const groundOf = (r: Resident): Box => r.footprint.ground;
/** Its signpost's post on side `side`, door at (0, 0). */
const postOf = (r: Resident, side: 1 | -1): Box => {
  const x = signSpotOn(r.sign, side);
  return [x + SIGN_POST[0], SIGN_POST[1], x + SIGN_POST[2], SIGN_POST[3]];
};

/** What stands on the island while one building is lifted: the layout without it, indexed for asking. */
interface Drawn {
  readonly L: Layout;
  readonly land: (x: number, y: number, h: number) => boolean;
  /** Road samples by cell: x, y, painted radius. */
  readonly samples: ReadonlyMap<number, readonly number[]>;
  readonly buildings: readonly {
    readonly appId: string;
    readonly ground: Box;
    readonly post: Box;
  }[];
  readonly lots: readonly { readonly plotId: string; readonly box: Box }[];
  readonly net: PathNet;
  readonly squareCells: ReadonlySet<number>;
}

const sampleKey = (i: number, j: number) => (i * 73856093) ^ (j * 19349663);

function drawnOf(
  M: WorldModel,
  placement: Placement,
  residents: readonly Resident[],
): Drawn {
  const L = layoutWorld(M, placement, residents);
  const byId = new Map(residents.map((r) => [r.id, r]));
  const samples = new Map<number, number[]>();
  for (const rd of L.roads)
    for (const s of rd.samples) {
      const k = sampleKey(Math.floor(s.x / CELL), Math.floor(s.y / CELL));
      let a = samples.get(k);
      if (!a) samples.set(k, (a = []));
      a.push(s.x, s.y, s.r);
    }
  const net = pathNet();
  for (const rd of L.roads) net.add(rd.pts);
  const squareCells = new Set<number>();
  for (const sq of L.squares) {
    const n = Math.ceil((sq.r * 0.8) / STEP);
    const ci = Math.round(sq.x / STEP);
    const cj = Math.round(sq.y / STEP);
    for (let di = -n; di <= n; di++)
      for (let dj = -n; dj <= n; dj++)
        if (Math.hypot(di, dj) * STEP < sq.r * 0.8)
          squareCells.add(cellKey(ci + di, cj + dj));
  }
  return {
    L,
    land: (x, y, h) => M.heightAt(x, y, L.islands) > h,
    samples,
    buildings: L.buildings.map((b) => {
      const r = byId.get(b.appId)!;
      return {
        appId: b.appId,
        ground: at(b.x, b.y, groundOf(r)),
        post: at(b.x, b.y, postOf(r, b.plot.side)),
      };
    }),
    lots: L.lots.map((p) => ({ plotId: p.id, box: lotPatch(p) })),
    net,
    squareCells,
  };
}

/** Whether box b covers a drawn road (its samples' painted radii). */
function onRoad(D: Drawn, b: Box): boolean {
  for (
    let i = Math.floor((b[0] - CELL) / CELL);
    i <= Math.floor((b[2] + CELL) / CELL);
    i++
  )
    for (
      let j = Math.floor((b[1] - CELL) / CELL);
      j <= Math.floor((b[3] + CELL) / CELL);
      j++
    ) {
      const a = D.samples.get(sampleKey(i, j));
      if (!a) continue;
      for (let k = 0; k < a.length; k += 3)
        if (toBox(a[k]!, a[k + 1]!, b) < a[k + 2]!) return true;
    }
  return false;
}

/** What drawn thing box G (a building's ground) would cover, or null when the ground is free. */
function blocked(
  D: Drawn,
  G: Box,
  skip: { readonly apps?: ReadonlySet<string>; readonly lot?: string } = {},
): DropRefusal | null {
  const mx = (G[0] + G[2]) / 2;
  const probes: Pt[] = [
    [G[0], G[1]],
    [G[2], G[1]],
    [G[0], G[3]],
    [G[2], G[3]],
    [mx, G[1]],
    [mx, G[3]],
    [G[0], (G[1] + G[3]) / 2],
    [G[2], (G[1] + G[3]) / 2],
    [mx, (G[1] + G[3]) / 2],
  ];
  if (!probes.every(([x, y]) => D.land(x, y, 0.1))) return { kind: "water" };
  const dock = D.L.dock;
  if (dock && toBox(dock.at[0], dock.at[1], G) < DOCK_CLEAR)
    return { kind: "dock" };
  // a building first: its name says more than the lane at its door
  for (const b of D.buildings)
    if (
      !skip.apps?.has(b.appId) &&
      (overlap(G, b.ground) || overlap(G, b.post))
    )
      return { kind: "building", appId: b.appId };
  if (D.L.squares.some((q) => onSquare(q, G))) return { kind: "square" };
  if (onRoad(D, G)) return { kind: "road" };
  for (const l of D.lots)
    if (l.plotId !== skip.lot && overlap(G, l.box))
      return { kind: "lot", plotId: l.plotId };
  return null;
}

/**
 * The way from a door at (x, y) to the nearest drawn road or square, over land
 * clear of every building's painted ground (its own crossed only straight down
 * out of its door) — as `layoutWorld` lays a door's lane. Null: none in reach.
 */
function wayOut(D: Drawn, x: number, y: number, G: Box): Pt[] | null {
  const free = (px: number, py: number) =>
    D.land(px, py, 0.08) &&
    !D.buildings.some((b) => toBox(px, py, b.ground) < 4) &&
    (toBox(px, py, G) > 0 || (Math.abs(px - x) < 14 && py >= y));
  const goal = (px: number, py: number): Pt | null =>
    D.net.at(px, py) ??
    (D.squareCells.has(cellKey(px / STEP, py / STEP)) ? [px, py] : null);
  return cheapestWay([x, y + 6], free, goal, LANE_REACH);
}

/** The trunk nodes (`trunkOf`: 0 its root, k slot k-1) island I's drawn roads already use. */
function trunkNodesDrawn(
  M: WorldModel,
  I: Island,
  placement: Placement,
  L: Layout,
): Set<number> {
  const T = trunkOf(M, I);
  const need = new Set<number>();
  const mark = (k0: number) => {
    for (let k = k0; k > 0 && !need.has(k); k = T.par[k]!) need.add(k);
  };
  const active = new Set(L.active.map((s) => s.id));
  const shown = new Set(L.islands.map((J) => J.id));
  const front = new Set<number>();
  I.slots.forEach((s, k) => {
    if (!active.has(s.id)) return;
    mark(k + 1);
    for (const p of placement.plots[s.id] ?? []) {
      if (p.retired) continue;
      if (p.edge) mark(p.edge);
      if (p.landing !== null) front.add(p.landing);
    }
  });
  for (const l of T.landings)
    if (shown.has(l.island) || front.has(l.island)) mark(l.slotNode);
  if (I.home && !need.size && I.slots.length) mark(1);
  return need;
}

/**
 * The district a building dropped with its ground G belongs to: the one whose
 * territory its door stands deepest in, unless opening it would draw a road
 * (its trunk) or a square over the building — then the next deepest. Null
 * when every district would.
 */
function districtFor(
  M: WorldModel,
  I: Island,
  placement: Placement,
  D: Drawn,
  x: number,
  y: number,
  G: Box,
): Slot | null {
  const T = trunkOf(M, I);
  const drawn = trunkNodesDrawn(M, I, placement, D.L);
  const order = [...I.slots].sort(
    (a, b) => M.territoryMargin(b, x, y) - M.territoryMargin(a, x, y),
  );
  for (const s of order) {
    // the trunk opening it would lay
    let roadOver = false;
    for (let k = s.k + 1; k > 0 && !drawn.has(k); k = T.par[k]!)
      if (onLine(T.edges[k - 1]!.pts, ROAD_R.trunk, G)) roadOver = true;
    if (roadOver) continue;
    // the square its plots would now make (`layoutWorld`: two on its ring, three near)
    if (!D.L.squares.some((q: Square) => q.slot === s.id)) {
      const shown = (placement.plots[s.id] ?? []).filter(
        (p) => !p.retired && !p.wild,
      );
      const ring = shown.filter((p) => p.ring).length;
      const near =
        shown.filter((p) => Math.hypot(p.x - s.x, p.y - s.y) < SQUARE_NEAR)
          .length + (Math.hypot(x - s.x, y - s.y) < SQUARE_NEAR ? 1 : 0);
      if (ring >= 2 && near >= 3 && onSquare(s, G)) continue;
    }
    return s;
  }
  return null;
}

/** Every plot of a placement, in the order they were made. */
const allPlots = (placement: Placement): Plot[] =>
  Object.values(placement.plots)
    .flat()
    .sort((a, b) => a.seq - b.seq);

/**
 * Lifts app `appId`'s building: where it may be dropped, judged by what the
 * island draws without it. Null when it has no plot. One layout.
 */
export function liftBuilding(
  M: WorldModel,
  placement: Placement,
  residents: readonly Resident[],
  appId: string,
): Lift | null {
  const app = residents.find((r) => r.id === appId);
  const from = plotById(placement, placement.occupant[appId]);
  if (!app || !from) return null;
  const others = residents.filter((r) => r !== app);
  // the island with it lifted: its plot is no lot (nothing to keep off, its lane not laid)
  const without: Placement = {
    plots: {
      ...placement.plots,
      [from.slot]: placement.plots[from.slot]!.map((p) =>
        p.id === from.id ? { ...p, wild: true } : p,
      ),
    },
    occupant: Object.fromEntries(
      Object.entries(placement.occupant).filter(([id]) => id !== appId),
    ),
  };
  const D = drawnOf(M, without, others);
  const byId = new Map(residents.map((r) => [r.id, r]));
  const standing = new Map<string, string>();
  for (const r of residents) {
    const pid = placement.occupant[r.id];
    if (pid && !standing.has(pid)) standing.set(pid, r.id);
  }
  const ground = groundOf(app);
  /** The side whose signpost stands on free ground (the preferred one when both or neither do). */
  const sideAt = (
    r: Resident,
    x: number,
    y: number,
    prefer: 1 | -1,
    skip: ReadonlySet<string>,
  ): 1 | -1 => {
    for (const side of [prefer, -prefer as 1 | -1])
      if (!blocked(D, at(x, y, postOf(r, side)), { apps: skip })) return side;
    return prefer;
  };

  // the existing plots: its own, each empty lot its ground fits on, each
  // building it can trade places with (each fitting on the other's ground)
  const targets: MoveTarget[] = [{ kind: "stay", plot: from }];
  const none = new Set<string>();
  for (const p of allPlots(placement)) {
    if (p.id === from.id || p.retired) continue;
    const occ = standing.get(p.id) ?? null;
    if (!occ) {
      if (blocked(D, at(p.x, p.y, ground), { lot: p.id })) continue;
      const side = sideAt(app, p.x, p.y, p.side, none);
      targets.push({
        kind: "plot",
        plot: p,
        other: null,
        boxes: plotBoxes(app, side),
      });
      continue;
    }
    const other = byId.get(occ)!;
    const skip = new Set([occ]);
    const mine = at(p.x, p.y, ground);
    const theirs = at(from.x, from.y, groundOf(other));
    if (blocked(D, mine, { apps: skip }) || blocked(D, theirs, { apps: skip }))
      continue;
    if (overlap(mine, theirs)) continue;
    targets.push({
      kind: "plot",
      plot: p,
      other: occ,
      boxes: plotBoxes(app, sideAt(app, p.x, p.y, p.side, skip)),
      otherBoxes: plotBoxes(
        other,
        sideAt(other, from.x, from.y, from.side, skip),
      ),
    });
  }

  const atPoint = (x: number, y: number): Drop => {
    const G = at(x, y, ground);
    const why = blocked(D, G);
    if (why) return no(why);
    const I = D.L.islands.find(
      (J) => J.slots.length > 0 && M.height(J, x, y) > 0.1,
    );
    if (!I) return no({ kind: "water" });
    const s = districtFor(M, I, without, D, x, y, G);
    if (!s) return no({ kind: "road" });
    const lane = wayOut(D, x, y, G);
    if (!lane) return no({ kind: "no-way-out" });
    const B: PlotBoxes = plotBoxes(app, sideAt(app, x, y, from.side, none));
    const list = placement.plots[s.id] ?? [];
    return ok({
      kind: "new",
      plot: {
        id: `${s.id}:${list.length}`,
        n: list.length,
        seq: allPlots(placement).length,
        slot: s.id,
        x,
        y,
        g: B.g,
        u: B.u,
        k: B.k,
        side: B.side,
        lane,
        ring: false,
        street: null,
        arc: null,
        edge: null,
        landing: null,
        row: null,
        tags: [...M.terrainTags(I, x, y), "lane"],
        feat: null,
        group: app.group,
        region: app.region,
        wild: false,
        retired: false,
      },
    });
  };

  const confirm = (target: MoveTarget): Drop => {
    if (target.kind === "stay") return ok(target);
    const next = applyMove(placement, residents, appId, target);
    const L = layoutWorld(M, next, residents);
    // each building that moved: its painted ground clear of every road as now
    // laid but its own lane (which leaves from its door), and of the squares
    const moved: [Resident, Plot][] = [
      [app, plotById(next, next.occupant[appId])!],
    ];
    if (target.kind === "plot" && target.other)
      moved.push([
        byId.get(target.other)!,
        plotById(next, next.occupant[target.other])!,
      ]);
    for (const [r, p] of moved) {
      const G = at(p.x, p.y, groundOf(r));
      const own = `:${M.seed}:${p.id}`;
      for (const rd of L.roads)
        if (
          !rd.key.endsWith(own) &&
          rd.samples.some((s) => toBox(s.x, s.y, G) < s.r)
        )
          return no({ kind: "road" });
      if (L.squares.some((q) => onSquare(q, G))) return no({ kind: "square" });
    }
    return ok(target);
  };

  return { appId, from, targets, at: atPoint, confirm };
}
