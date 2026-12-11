// Moving a building by hand, where the island LOOKS free (task-1796955922-fe9j84):
// Image Studio is lifted, held over Files (refused: "Over Files" — shot
// zoomed out and in), dropped below Debug's lane where it once snapped home
// shown free (the island laid a lane over it at release: that drop alone must
// land), then on the Fairground south-west of Files and Mail, then on Brindle
// Isle below the Market Green label. Each drop must POST
// /api/isle/plots/move for image-studio and be `applied`.
//
// The camera is driven by the wheel only (no drag: its inertia is not
// predictable) and tracked here with the engine's own formulas — the camera
// opens on the hero, who stands by the first square — so a world point is put
// under the cursor without reading anything back from the canvas.
//
// It reads and restores world 1/9's rows (a worktree's fork of main's island):
// the drops are undone when it ends.
//
// Usage:
//   ./equin run plugins/apps/plugins/isle/plugins/world-view/e2e/move-drop.ts \
//     --out "$EQUIN_SCRATCH/isle-move"

import { mkdirSync } from "node:fs";
import {
  openDeployDb,
  pathUrl,
  requireArg,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import {
  layoutWorld,
  WorldModel,
  type Placement,
  type Plot,
  type Resident,
} from "@plugins/apps/plugins/isle/plugins/world/core";
import type { Page } from "playwright";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["stateful"],
    why: "Needs world 1/9's rows as forked from main (Image Studio on 0.3:3); restores them after.",
  },
} satisfies E2eScript;

const out = requireArg(
  "out",
  "./equin run plugins/apps/plugins/isle/plugins/world-view/e2e/move-drop.ts --out <dir>",
);
mkdirSync(out, { recursive: true });
const WORLD = "1/9";
const SEED = 1;
const MOVER = "image-studio";
const VIEW = { width: 1728, height: 963 };
/** Drops judged free on the stored island (`drop.test.ts`), tried in turn. */
const FAIRGROUND: [number, number][] = [
  [1975, 2925],
  [1975, 2900],
  [2000, 2950],
];
const BRINDLE: [number, number][] = [
  [6475, 1550],
  [6450, 1575],
  [6525, 1525],
];
/** Shown free, and once laid with a lane over it so the drop snapped home (task-1796955922-fe9j84). */
const ONCE_SNAPPED: [number, number] = [3104, 1608];
/** A point over Files' painted ground. */
const OVER_FILES = (x: number, y: number): [number, number] => [x + 40, y - 30];

interface Row extends Record<string, unknown> {
  world: string;
  plot_id: string;
  slot: string;
  n: number;
  seq: number;
  geometry: Record<string, unknown>;
  occupant: string | null;
  moved_by_user: boolean;
  wild: boolean;
  retired: boolean;
  group: string;
  region: string;
}

const db = openDeployDb();
const saved = await db.query<Row>(
  `SELECT world, plot_id, slot, n, seq, geometry, occupant, moved_by_user, wild, retired, "group", region
     FROM isle_plots WHERE world = $1`,
  [WORLD],
);
if (!saved.some((r) => r.occupant === MOVER))
  throw new Error(`no plot holds ${MOVER} in world ${WORLD}`);

async function restore(): Promise<void> {
  await db.query(`DELETE FROM isle_plots WHERE world = $1`, [WORLD]);
  for (const r of saved)
    await db.query(
      `INSERT INTO isle_plots (world, plot_id, slot, n, seq, geometry, occupant, moved_by_user, wild, retired, "group", region)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        r.world,
        r.plot_id,
        r.slot,
        r.n,
        r.seq,
        JSON.stringify(r.geometry),
        r.occupant,
        r.moved_by_user,
        r.wild,
        r.retired,
        r.group,
        r.region,
      ],
    );
}

// the island as stored: where the hero (and so the camera) starts, the world rect
const placement: Placement = (() => {
  const plots: Record<string, Plot[]> = {};
  const occupant: Record<string, string> = {};
  for (const r of saved) {
    (plots[r.slot] ??= []).push({
      ...(r.geometry as object),
      id: r.plot_id,
      n: r.n,
      seq: r.seq,
      slot: r.slot,
      group: r.group,
      region: r.region,
      wild: r.wild,
      retired: r.retired,
    } as Plot);
    if (r.occupant) occupant[r.occupant] = r.plot_id;
  }
  for (const l of Object.values(plots)) l.sort((a, b) => a.n - b.n);
  return { plots, occupant };
})();
// squares and the rect depend on the plots alone: any footprint will do
const stand: Resident[] = Object.keys(placement.occupant).map((id) => ({
  id,
  group: "_",
  region: "_",
  footprint: {
    w: 100,
    depth: 50,
    ground: [-60, -40, 60, 20],
    upper: [-50, -120, 50, -40],
  },
  setting: ["lane"],
  sign: { left: -60, right: 60 },
  signHalf: 40,
}));
const M = new WorldModel(SEED);
const L = layoutWorld(M, placement, stand);
const doorOf = (id: string) => {
  const p = Object.values(placement.plots)
    .flat()
    .find((q) => q.id === placement.occupant[id])!;
  return [p.x, p.y] as [number, number];
};

/** The engine's camera, tracked through the wheel (renderer engine.ts: zoomAt / applyZoom / camBounds). */
class Cam {
  x: number;
  y: number;
  z: number;
  constructor(
    readonly vw: number,
    readonly vh: number,
  ) {
    const sq = L.squares[0]!;
    this.x = sq.x - 40;
    this.y = sq.y + 60 - 40;
    this.z = Math.max(0.6, Math.min(1.3, Math.min(vw, vh * 1.3) / 1100));
  }
  get zMin() {
    const [x0, y0, x1, y1] = L.rect;
    return Math.max(0.08, Math.min(this.vw / (x1 - x0), this.vh / (y1 - y0)));
  }
  screen(wx: number, wy: number) {
    return {
      x: (wx - this.x) * this.z + this.vw / 2,
      y: (wy - this.y) * this.z + this.vh / 2,
    };
  }
  wheel(sx: number, sy: number, dy: number) {
    const wx = (sx - this.vw / 2) / this.z + this.x;
    const wy = (sy - this.vh / 2) / this.z + this.y;
    this.z = Math.max(
      this.zMin,
      Math.min(2.6, this.z * Math.exp(-dy * 0.0016)),
    );
    this.x = wx - (sx - this.vw / 2) / this.z;
    this.y = wy - (sy - this.vh / 2) / this.z;
    const [rx0, ry0, rx1, ry1] = L.rect;
    const hw = this.vw / 2 / this.z;
    const hh = this.vh / 2 / this.z;
    const clamp = (v: number, a0: number, a1: number, h: number) =>
      h * 2 >= a1 - a0 ? (a0 + a1) / 2 : Math.max(a0 + h, Math.min(a1 - h, v));
    const cx = clamp(this.x, rx0, rx1, hw);
    const cy = clamp(this.y, ry0, ry1, hh);
    if (cx !== this.x || cy !== this.y)
      throw new Error("the camera would hit the world's edge: not tracked");
  }
}

interface MoveCall {
  status: number;
  body: { world: string; writes: { occupant?: string | null }[] };
  outcome: string;
}

let failed = false;
try {
  await withBrowser(async (h) => {
    const { page } = await h.session({ viewport: VIEW });
    const cam = new Cam(VIEW.width, VIEW.height);
    const cursor = () =>
      page.evaluate(() => document.querySelector("canvas")!.style.cursor);
    const wheel = async (sx: number, sy: number, dy: number, n: number) => {
      await page.mouse.move(sx, sy);
      for (let k = 0; k < n; k++) {
        await page.mouse.wheel(0, dy);
        cam.wheel(sx, sy, dy);
        await page.waitForTimeout(120);
      }
      await page.waitForTimeout(1500);
    };
    const onScreen = (p: { x: number; y: number }) =>
      p.x > 60 && p.x < VIEW.width - 60 && p.y > 60 && p.y < VIEW.height - 60;

    /** Lifts the building whose door is at (wx, wy): held on its body until the cursor grabs. */
    async function lift(wx: number, wy: number): Promise<void> {
      for (const dy of [-50, -90, -20, -130]) {
        // a grab point off screen (a building at the view's edge): the next one
        const s = cam.screen(wx, wy + dy);
        if (!onScreen(s)) continue;
        await page.mouse.move(s.x, s.y);
        await page.mouse.down();
        await page.waitForTimeout(500);
        if ((await cursor()) === "grabbing") return;
        await page.mouse.up();
        await page.waitForTimeout(400);
      }
      await page.screenshot({ path: `${out}/no-lift.png` });
      throw new Error(`nothing lifted at door (${wx}, ${wy})`);
    }

    /** Moves the held building's door to (wx, wy) and lets go: the move call, or null when the drop was refused. */
    async function dropAt(
      page: Page,
      wx: number,
      wy: number,
      shot: string,
    ): Promise<MoveCall | null> {
      const s = cam.screen(wx, wy);
      if (!onScreen(s))
        throw new Error(`(${wx}, ${wy}) is off screen at ${JSON.stringify(s)}`);
      await page.mouse.move(s.x, s.y, { steps: 25 });
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${out}/${shot}-held.png` });
      // a drop that lands sends its move on release; a refused one sends none.
      // Wait for the request, not the answer: a busy server answering late is
      // still a move made (and must be awaited before the rows are restored)
      const req = page
        .waitForRequest(
          (r) =>
            r.url().includes("/api/isle/plots/move") && r.method() === "POST",
          { timeout: 3000 },
        )
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === "TimeoutError") return null;
          throw err;
        });
      await page.mouse.up();
      const sent = await req;
      const r = sent ? await sent.response() : null;
      if (sent && !r) throw new Error(`${shot}: the move call got no answer`);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${shot}-after.png` });
      if (!r) return null;
      const call: MoveCall = {
        status: r.status(),
        body: r.request().postDataJSON() as MoveCall["body"],
        outcome: ((await r.json()) as { outcome: string }).outcome,
      };
      console.log(`POST /api/isle/plots/move → ${call.status} ${call.outcome}`);
      return call;
    }

    async function dropSomewhere(
      from: [number, number],
      spots: [number, number][],
      name: string,
      before?: () => Promise<void>,
    ): Promise<[number, number]> {
      for (const [i, [x, y]] of spots.entries()) {
        await lift(from[0], from[1]);
        if (before) await before();
        const call = await dropAt(page, x, y, `${name}-${i}`);
        if (!call) {
          console.log(`${name}: (${x}, ${y}) refused — no move call`);
          continue;
        }
        if (call.status !== 200)
          throw new Error(`${name}: move answered ${call.status}`);
        if (call.outcome !== "applied")
          throw new Error(`${name}: move was ${call.outcome}`);
        if (call.body.world !== WORLD)
          throw new Error(`${name}: wrote world ${call.body.world}`);
        if (!call.body.writes.some((w) => w.occupant === MOVER))
          throw new Error(
            `${name}: the move names no ${MOVER}: ${JSON.stringify(call.body)}`,
          );
        console.log(`${name}: dropped at (${x}, ${y}) — applied`);
        return [x, y];
      }
      throw new Error(`${name}: every drop refused`);
    }

    page.on("pageerror", (e) =>
      console.log("pageerror:", String(e).slice(0, 300)),
    );
    await page.goto(pathUrl("/isle"));
    const start = page.getByRole("button", { name: "Start", exact: true });
    await start.waitFor({ timeout: 120_000 });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent?.trim() === "Start" && !b.disabled,
        ),
      undefined,
      { timeout: 180_000 },
    );
    await start.click({ force: true });
    await page.waitForTimeout(6000);
    // out, about the centre: the home island's east and west in view
    await wheel(VIEW.width / 2, VIEW.height / 2, 120, 4);
    await page.screenshot({ path: `${out}/0-island.png` });

    // 1. held over Files: refused, its reason under the ghost — out, then in
    const studio = doorOf(MOVER);
    const files = doorOf("file-explorer");
    await lift(studio[0], studio[1]);
    const over = cam.screen(...OVER_FILES(files[0], files[1]));
    await page.mouse.move(over.x, over.y, { steps: 25 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/1-refused-zoomed-out.png` });
    await wheel(over.x, over.y, -120, 4);
    await page.screenshot({ path: `${out}/1-refused-zoomed-in.png` });
    // let go over Files: nothing written, it settles home
    const none = await dropAt(
      page,
      ...OVER_FILES(files[0], files[1]),
      "1-over-files",
    );
    if (none) throw new Error("a drop over Files was written");
    await wheel(VIEW.width / 2, VIEW.height / 2, 120, 4);

    // 2. where a drop shown free once snapped home: it must land, first try
    const snapped = await dropSomewhere(
      studio,
      [ONCE_SNAPPED],
      "2-once-snapped",
    );

    // 2b. the Fairground, south-west of Files and Mail
    const fair = await dropSomewhere(snapped, FAIRGROUND, "2b-fairground");

    // 3. Brindle Isle, below Market Green. Both in view at z ≈ 0.25 with the
    // camera between them: in about the centre, then out about a point chosen
    // so the camera shifts there (the world under it stays put)
    await wheel(VIEW.width / 2, VIEW.height / 2, -120, 3);
    const z1 = cam.z;
    const n = Math.ceil(
      Math.log(0.25 / z1) / Math.log(Math.exp(-120 * 0.0016)),
    );
    const z2 = z1 * Math.exp(-120 * 0.0016 * n);
    const k = 1 / z2 - 1 / z1;
    const want = {
      x: (fair[0] + BRINDLE[0]![0]) / 2,
      y: (fair[1] + BRINDLE[0]![1]) / 2,
    };
    await wheel(
      VIEW.width / 2 - (want.x - cam.x) / k,
      VIEW.height / 2 - (want.y - cam.y) / k,
      120,
      n,
    );
    await page.screenshot({ path: `${out}/3-both.png` });
    await dropSomewhere(fair, BRINDLE, "3-brindle", async () => {
      const b = cam.screen(BRINDLE[0]![0], BRINDLE[0]![1]);
      await page.mouse.move(b.x, b.y, { steps: 25 });
      await wheel(b.x, b.y, -120, 3);
    });
    console.log(`screenshots: ${out}`);
  });
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await restore();
  await db.close();
  console.log(`world ${WORLD}'s ${saved.length} rows restored`);
}
if (failed) process.exit(1);
console.log("PASS move-drop");
