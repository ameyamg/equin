// Moving a building by hand: the placement once it went where it was dropped
// (`drop.ts` decides where it may go — wherever it looks like it can). Pure.
// The plot it leaves is an empty lot; a NEW plot may be made over it (and over
// an empty wild lot, drawn as bare land), which retires it — so a building can
// be nudged a little way, and dropped wherever the land looks free.

import {
  plotById,
  type Placement,
  type Plot,
  type Resident,
} from "./placement";
import { plotsClash, type PlotBoxes } from "./sites";

/** Where a lifted building may be dropped. */
export type MoveTarget =
  /** Back on the plot it stands on: a drop over its own spot reuses it (no move). */
  | { readonly kind: "stay"; readonly plot: Plot }
  /** An existing empty lot, refitted to it (`boxes`). */
  | {
      readonly kind: "plot";
      readonly plot: Plot;
      readonly other: null;
      readonly boxes: PlotBoxes;
    }
  /** A swap with the app standing there: each refitted to the other's plot. */
  | {
      readonly kind: "plot";
      readonly plot: Plot;
      readonly other: string;
      readonly boxes: PlotBoxes;
      readonly otherBoxes: PlotBoxes;
    }
  /** A new plot made for it where it was dropped (its id the district's next). */
  | { readonly kind: "new"; readonly plot: Plot };

/** Who stands on each plot among the present residents. */
function standing(
  placement: Placement,
  residents: readonly Resident[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of residents) {
    const pid = placement.occupant[r.id];
    if (pid && !out.has(pid)) out.set(pid, r.id);
  }
  return out;
}

/**
 * The plots a new plot for a moved building may be made over: nothing stands
 * on them once it has moved, and nothing is drawn there — the plot it leaves
 * (hidden while it is lifted) and every empty lot given back to nature
 * (`wild`, drawn as the land it is). `applyMove` retires the ones the new
 * plot overlaps, so no two live plots ever share ground.
 */
function clearable(
  placement: Placement,
  residents: readonly Resident[],
  from: Plot,
): Set<string> {
  const taken = standing(placement, residents);
  const out = new Set([from.id]);
  for (const p of allPlots(placement))
    if (p.wild && !p.retired && !taken.has(p.id)) out.add(p.id);
  return out;
}

/** Every plot of a placement, in the order they were made. */
function allPlots(placement: Placement): Plot[] {
  return Object.values(placement.plots)
    .flat()
    .sort((a, b) => a.seq - b.seq);
}

const withBoxes = (p: Plot, B: PlotBoxes): Plot => ({
  ...p,
  g: B.g,
  u: B.u,
  k: B.k,
  side: B.side,
  wild: false,
});

/**
 * The placement once `appId`'s building went to `target` (one a `Lift`
 * offered): the plot it lands on fitted to it, the swapped app's building on
 * the plot it left. Pure. Throws when the target no longer stands as it was
 * offered (the lot taken, the other app gone).
 */
export function applyMove(
  placement: Placement,
  residents: readonly Resident[],
  appId: string,
  target: MoveTarget,
): Placement {
  const byId = new Map(residents.map((r) => [r.id, r]));
  const app = byId.get(appId);
  const from = plotById(placement, placement.occupant[appId]);
  if (!app || !from)
    throw new Error(`isle move: ${appId} has no plot to move from`);
  if (target.kind === "stay") {
    if (target.plot.id !== from.id)
      throw new Error(
        `isle move: ${appId} no longer stands on ${target.plot.id}`,
      );
    return placement;
  }
  const plots: Record<string, Plot[]> = {};
  for (const [k, l] of Object.entries(placement.plots)) plots[k] = [...l];
  const occupant: Record<string, string> = { ...placement.occupant };
  const put = (p: Plot) => {
    const L = (plots[p.slot] ??= []);
    if (p.n === L.length) L.push(p);
    else if (L[p.n]?.id === p.id) L[p.n] = p;
    else
      throw new Error(`isle move: plot ${p.id} does not follow its district`);
  };
  if (target.kind === "new") {
    put(target.plot);
    occupant[appId] = target.plot.id;
    // what it was made over is no land any more (kept for its positional id)
    for (const id of clearable(placement, residents, from)) {
      const q = plotById(placement, id)!;
      if (plotsClash(target.plot, q)) put({ ...q, retired: true });
    }
    return { plots, occupant };
  }
  const on = [...standing(placement, residents)].find(
    ([pid]) => pid === target.plot.id,
  )?.[1];
  if ((on ?? null) !== target.other)
    throw new Error(
      `isle move: ${target.plot.id} is no longer ${target.other ? `${target.other}'s` : "empty"}`,
    );
  put(withBoxes(target.plot, target.boxes));
  occupant[appId] = target.plot.id;
  if (target.other) {
    if (!byId.has(target.other))
      throw new Error(`isle move: ${target.other} is not present`);
    put(withBoxes(from, target.otherBoxes));
    occupant[target.other] = from.id;
  }
  return { plots, occupant };
}

/**
 * The placement once empty lot `plotId` was given back to nature: the plot
 * kept (`wild`), and whoever absent still held it let go — on its return that
 * app is placed anew, like any app without a plot. Pure. Throws when a present
 * resident stands on it (only an empty lot may be restored) or it is unknown.
 */
export function restoreLot(
  placement: Placement,
  residents: readonly Resident[],
  plotId: string,
): Placement {
  const p = plotById(placement, plotId);
  if (!p) throw new Error(`isle restore: no plot ${plotId}`);
  const on = standing(placement, residents).get(p.id);
  if (on) throw new Error(`isle restore: ${on} stands on ${p.id}`);
  const plots: Record<string, Plot[]> = {};
  for (const [k, l] of Object.entries(placement.plots)) plots[k] = [...l];
  plots[p.slot]![p.n] = { ...p, wild: true };
  const occupant: Record<string, string> = {};
  for (const [app, pid] of Object.entries(placement.occupant))
    if (pid !== p.id) occupant[app] = pid;
  return { plots, occupant };
}
