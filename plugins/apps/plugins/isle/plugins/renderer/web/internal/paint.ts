// What is painted onto a tile from the layout: roads (plain worn earth, soft
// verges, grit, grass creeping in, stones), bridges (planks over the water),
// district squares (rings of old flagstones), empty lots (a fenced patch with
// a blank stake), and the signposts drawn over everything. Each takes
// `snow`: December's look of the same thing, on the snowy meadow.

import {
  hash,
  lotPatch,
  roadHash,
  SQUARE_FLAT,
  SQUARE_PAVED,
  vnoise,
  type Plot,
  type Road,
  type Square,
} from "@plugins/apps/plugins/isle/plugins/world/core";
import { INK, blob, ring, seeded, ss, stone, strHash, type Ctx } from "./kit";

const inBox =
  (bx0: number, by0: number, bx1: number, by1: number) =>
  (s: { x: number; y: number }, m: number) =>
    s.x > bx0 - m && s.x < bx1 + m && s.y > by0 - m && s.y < by1 + m;

const visibleRoads = (
  roads: readonly Road[],
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
) =>
  roads.filter(
    (r) =>
      !(
        r.bbox[2] < bx0 ||
        r.bbox[0] > bx1 ||
        r.bbox[3] < by0 ||
        r.bbox[1] > by1
      ),
  );

const ROAD_EARTH = "#c7b58b";
const TUFT_DARK = "rgba(60,74,38,.62)";
const TUFT_LITE = "rgba(150,158,92,.62)";

// December: snow in the light, its shade, the trodden snow of a road's
// shoulders, damp earth where feet keep it open, dry straw poking through.
const SNOW = "rgba(246,248,250,.9)";
const SNOW_SHADE = "rgba(150,172,208,.42)";
const SNOW_TRODDEN = "rgb(236,240,244)";
const DAMP_EARTH = "rgba(164,148,120,.92)";
const STRAW_DARK = "rgba(122,100,62,.62)";
const STRAW_LITE = "rgba(182,158,100,.7)";

/** A round blot added to a path (its own subpath: many of them fill as one even wash). */
function dab(
  P: Path2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
): void {
  P.moveTo(x + Math.cos(rot) * rx, y + Math.sin(rot) * rx);
  P.ellipse(x, y, rx, ry, rot, 0, 6.2832);
}

type InBox = ReturnType<typeof inBox>;
interface SeenRoad {
  readonly r: Road;
  readonly h: number;
}

/** Every road's samples as one shape (a single fill: an even wash, no banding where samples overlap or roads meet). */
function roadBody(
  vis: readonly SeenRoad[],
  inB: InBox,
  grow: number,
  wob: number,
): Path2D {
  const P = new Path2D();
  for (const { r, h } of vis)
    r.samples.forEach((s, i) => {
      if (s.bridge || !inB(s, 52)) return;
      const rr = s.r + grow + (wob ? (hash(i, h + 31) - 0.5) * wob : 0);
      P.moveTo(s.x + rr, s.y);
      P.ellipse(s.x, s.y, rr, rr * 0.85, 0, 0, 6.2832);
    });
  return P;
}

/**
 * Roads under snow: a trodden track. The shoulders lie under packed snow; a
 * much-used road keeps a band of damp earth down its middle, uneven, snow
 * biting into it; a little-used path is snowed over but for a broken trodden
 * line and a few footprints. Cool shade where the verge was green, ice for
 * puddles, a few dry tufts, white-topped stones.
 */
function paintSnowRoads(g: Ctx, vis: readonly SeenRoad[], inB: InBox): void {
  g.fillStyle = "rgba(150,172,208,.13)";
  g.fill(roadBody(vis, inB, 9, 7));
  g.fillStyle = "rgba(150,172,208,.2)";
  g.fill(roadBody(vis, inB, 4, 4));
  g.fillStyle = "rgba(118,138,176,.16)";
  g.fill(roadBody(vis, inB, 1.6, 0));
  const B = roadBody(vis, inB, 0, 0);
  g.fillStyle = SNOW_TRODDEN;
  g.fill(B);
  g.save();
  g.clip(B);
  // each a single shape over every road, so tracks join where roads meet
  const track = new Path2D();
  const bank = new Path2D();
  const faint = new Path2D();
  const steps = new Path2D();
  const bites = new Path2D();
  for (const { r, h } of vis) {
    const L = r.samples;
    if (r.wear < 0.62) {
      for (let i = 0; i < L.length; i++) {
        const s = L[i]!;
        if (s.bridge || !inB(s, 16)) continue;
        const rot = Math.atan2(s.uy, s.ux);
        // the line breaks off and picks up again
        if (vnoise(s.x / 14 + 3, s.y / 14 + 9) > 0.36)
          dab(faint, s.x, s.y, 2.6, Math.max(1.3, s.r * 0.17), rot);
        if (i % 3 === 0 && hash(i, h + 52) < 0.55) {
          const o = ((i / 3) & 1 ? -1 : 1) * 2.3;
          dab(steps, s.x - s.uy * o, s.y + s.ux * o * 0.85, 1.9, 1.1, rot);
        }
      }
      continue;
    }
    const m = 0.2 + 0.42 * ss(0.6, 1, r.wear);
    for (let i = 0; i < L.length; i++) {
      const s = L[i]!;
      if (s.bridge || !inB(s, 40)) continue;
      const rr = s.r * m * (0.78 + vnoise(s.x / 20 + 5, s.y / 20) * 0.5);
      const o = (vnoise(s.x / 30 + 40, s.y / 30) - 0.5) * s.r * 0.3;
      const x = s.x - s.uy * o;
      const y = s.y + s.ux * o * 0.85;
      track.moveTo(x + rr, y);
      track.ellipse(x, y, rr, rr * 0.85, 0, 0, 6.2832);
      bank.moveTo(x + rr + 2.2, y);
      bank.ellipse(x, y, rr + 2.2, (rr + 2.2) * 0.85, 0, 0, 6.2832);
      // snow biting into the band
      const h1 = hash(i, h + 61);
      if (i % 2 || h1 > 0.42) continue;
      const side = hash(i, h + 62) < 0.5 ? -1 : 1;
      const bo = o + side * (rr + s.r * (hash(i, h + 63) * 0.2 - 0.04));
      dab(
        bites,
        s.x - s.uy * bo,
        s.y + s.ux * bo * 0.85,
        3 + hash(i, h + 64) * 5,
        // a narrow track is nibbled, not cut
        Math.min(2 + hash(i, h + 65) * 3, rr * 0.55 + 1),
        Math.atan2(s.uy, s.ux),
      );
    }
  }
  g.fillStyle = "rgba(150,150,150,.4)";
  g.fill(faint);
  g.fillStyle = "rgba(112,128,158,.5)";
  g.fill(steps);
  // the bank's shaded wall, up and to the left of the track
  g.save();
  g.translate(-0.8, -1.1);
  g.fillStyle = "rgba(146,164,196,.5)";
  g.fill(bank);
  g.restore();
  g.fillStyle = DAMP_EARTH;
  g.fill(track);
  g.fillStyle = "rgba(236,240,244,.92)";
  g.fill(bites);
  g.lineCap = "round";
  for (const { r, h } of vis) {
    const L = r.samples;
    if (r.kind === "trunk" || r.kind === "street") {
      // the odd puddle, frozen
      for (let i = 0; i < L.length; i += 9) {
        const s = L[i]!;
        if (s.bridge || s.r < 15 || !inB(s, 14) || hash(i, h + 95) > 0.045)
          continue;
        const o = (hash(i, h + 96) - 0.5) * s.r * 0.9;
        const x = s.x - s.uy * o;
        const y = s.y + s.ux * o * 0.85;
        const rx = 4 + hash(i, h + 97) * 5.5;
        const rot = Math.atan2(s.uy, s.ux) + (hash(i, h + 98) - 0.5);
        g.fillStyle = "rgba(196,212,228,.9)";
        g.beginPath();
        g.ellipse(x, y, rx, rx * 0.55, rot, 0, 7);
        g.fill();
        g.strokeStyle = "rgba(112,132,164,.5)";
        g.lineWidth = 0.8;
        g.stroke();
        g.strokeStyle = "rgba(255,255,255,.85)";
        g.beginPath();
        g.ellipse(x, y, rx * 0.62, rx * 0.3, rot, 3.4, 4.9);
        g.stroke();
      }
    }
    // blots of fresh snow and of its shade
    for (let i = 0; i < L.length; i += 3) {
      const s = L[i]!;
      if (s.bridge || !inB(s, 30)) continue;
      const h1 = hash(i, h + 41);
      const o = (hash(i, h + 42) - 0.5) * s.r * 1.6;
      g.fillStyle = h1 < 0.5 ? "rgba(246,248,250,.3)" : "rgba(150,172,208,.13)";
      g.beginPath();
      g.ellipse(
        s.x - s.uy * o,
        s.y + s.ux * o,
        5 + h1 * 7,
        4 + hash(i, h + 43) * 5,
        hash(i, h + 44) * 3.1,
        0,
        7,
      );
      g.fill();
    }
    // grit, kept to where feet go
    L.forEach((s, i) => {
      if (s.bridge || !inB(s, 6)) return;
      for (let q = 0; q < 2; q++) {
        const o = (hash(i, h + 71 + q) - 0.5) * s.r * 1.1;
        const a = (hash(i, h + 73 + q) - 0.5) * 4;
        g.fillStyle =
          hash(i, h + 75 + q) < 0.5
            ? "rgba(70,60,48,.28)"
            : "rgba(250,251,252,.55)";
        g.fillRect(s.x - s.uy * o + s.ux * a, s.y + s.ux * o + s.uy * a, 1, 1);
      }
    });
  }
  g.restore();
  g.lineCap = "round";
  for (const { r, h } of vis) {
    const L = r.samples;
    // a few dry tufts poking through along the edges
    const dark = new Path2D();
    const lite = new Path2D();
    L.forEach((s, i) => {
      if (s.bridge || !inB(s, 12)) return;
      for (let k = 0; k < 2; k++) {
        if (hash(i * 2 + k, h + 7) > 0.1) continue;
        const o = (k ? -1 : 1) * (s.r * 0.9 + hash(i, k + h) * 7 - 2);
        tuft(
          hash(i, h + 81 + k) < 0.55 ? dark : lite,
          s.x - s.uy * o,
          s.y + s.ux * o * 0.85,
          i,
          k + h,
        );
      }
    });
    g.lineWidth = 0.95;
    g.strokeStyle = STRAW_DARK;
    g.stroke(dark);
    g.strokeStyle = STRAW_LITE;
    g.stroke(lite);
    const caps = new Path2D();
    for (let i = 0; i < L.length; i += 3) {
      const s = L[i]!;
      if (s.bridge || !inB(s, 10) || hash(i, h + 3) > 0.3) continue;
      const o = (hash(i, h + 4) - 0.5) * s.r * 1.9;
      const t = hash(i, h + 6);
      const h5 = hash(i, h + 5);
      const x = s.x - s.uy * o;
      const y = s.y + s.ux * o * 0.85;
      const rad = 1.3 + h5 * h5 * 3.6;
      stone(g, x, y, rad, t, t * 3);
      snowCap(caps, x, y, rad, t * 3);
    }
    g.fillStyle = SNOW;
    g.fill(caps);
  }
}

/** Snow lying on a stone's top (the stone as `stone` draws it), added to a path. */
function snowCap(
  P: Path2D,
  x: number,
  y: number,
  rad: number,
  rot: number,
): void {
  dab(P, x - rad * 0.12, y - rad * 0.3, rad * 0.78, rad * 0.42, rot);
}

/** Three blades of grass at (x, y), added to a path. */
function tuft(P: Path2D, x: number, y: number, a: number, b: number): void {
  for (let q = -1; q <= 1; q++) {
    P.moveTo(x + q, y);
    P.lineTo(
      x + q * 2.2 + (hash(a + q, b) - 0.5) * 2,
      y - 3.5 - hash(q + 2, a) * 3,
    );
  }
}

/**
 * Roads: plain worn earth — one even wash with a soft verge and a faint pooled
 * edge, round blots of lighter and darker earth, grit, grass biting into the
 * edges, tufts along the verges and down a cart road's crown, small stones;
 * a little-used path half grown over; on a cart road the odd puddle. Nothing
 * runs along the road (no centre line, no ruts). Under snow: `paintSnowRoads`.
 */
export function paintRoads(
  g: Ctx,
  roads: readonly Road[],
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
  snow: boolean,
): void {
  const inB = inBox(bx0, by0, bx1, by1);
  const vis = visibleRoads(roads, bx0, by0, bx1, by1).map((r) => ({
    r,
    h: roadHash(r.key),
  }));
  if (!vis.length) return;
  if (snow) return paintSnowRoads(g, vis, inB);
  const body = (grow: number, wob: number) => roadBody(vis, inB, grow, wob);
  g.fillStyle = "rgba(156,146,92,.2)";
  g.fill(body(9, 7));
  g.fillStyle = "rgba(150,134,88,.3)";
  g.fill(body(4, 4));
  g.fillStyle = "rgba(110,94,62,.2)";
  g.fill(body(1.6, 0));
  const B = body(0, 0);
  g.fillStyle = ROAD_EARTH;
  g.fill(B);
  g.save();
  g.clip(B);
  // a little-used path is half grown over: the turf's green washed back into it
  for (const [lo, hi, a] of [
    [0, 0.62, 0.3],
    [0.62, 0.8, 0.15],
  ] as const) {
    const P = new Path2D();
    let any = false;
    for (const { r } of vis) {
      if (r.wear < lo || r.wear >= hi) continue;
      for (let i = 0; i < r.samples.length; i += 2) {
        const s = r.samples[i]!;
        if (s.bridge || !inB(s, 40)) continue;
        P.moveTo(s.x + s.r + 3, s.y);
        P.arc(s.x, s.y, s.r + 3, 0, 6.2832);
        any = true;
      }
    }
    if (any) {
      g.fillStyle = `rgba(126,136,78,${a})`;
      g.fill(P);
    }
  }
  g.lineCap = "round";
  for (const { r, h } of vis) {
    const L = r.samples;
    if (r.kind === "trunk" || r.kind === "street") {
      // the odd puddle where the road dips
      for (let i = 0; i < L.length; i += 9) {
        const s = L[i]!;
        if (s.bridge || s.r < 15 || !inB(s, 14) || hash(i, h + 95) > 0.045)
          continue;
        const o = (hash(i, h + 96) - 0.5) * s.r * 0.9;
        const x = s.x - s.uy * o;
        const y = s.y + s.ux * o * 0.85;
        const rx = 4 + hash(i, h + 97) * 5.5;
        const rot = Math.atan2(s.uy, s.ux) + (hash(i, h + 98) - 0.5);
        g.fillStyle = "rgba(92,108,116,.6)";
        g.beginPath();
        g.ellipse(x, y, rx, rx * 0.55, rot, 0, 7);
        g.fill();
        g.strokeStyle = "rgba(74,60,40,.4)";
        g.lineWidth = 0.8;
        g.stroke();
        g.strokeStyle = "rgba(232,240,238,.55)";
        g.beginPath();
        g.ellipse(x, y, rx * 0.62, rx * 0.3, rot, 3.4, 4.9);
        g.stroke();
      }
    }
    // washes of lighter and darker earth (round blots: nothing runs along the road)
    for (let i = 0; i < L.length; i += 3) {
      const s = L[i]!;
      if (s.bridge || !inB(s, 30)) continue;
      const h1 = hash(i, h + 41);
      const o = (hash(i, h + 42) - 0.5) * s.r * 1.6;
      g.fillStyle = h1 < 0.5 ? "rgba(232,218,176,.17)" : "rgba(118,98,64,.1)";
      g.beginPath();
      g.ellipse(
        s.x - s.uy * o,
        s.y + s.ux * o,
        5 + h1 * 7,
        4 + hash(i, h + 43) * 5,
        hash(i, h + 44) * 3.1,
        0,
        7,
      );
      g.fill();
    }
    // grass biting into the edges
    for (let i = 0; i < L.length; i += 2) {
      const s = L[i]!;
      if (s.bridge || !inB(s, 16)) continue;
      const h1 = hash(i, h + 61);
      if (h1 > 0.42) continue;
      const side = hash(i, h + 62) < 0.5 ? -1 : 1;
      const o = side * (s.r * (0.93 + hash(i, h + 63) * 0.2));
      g.fillStyle = h1 < 0.2 ? "rgba(122,134,74,.8)" : "rgba(140,148,84,.7)";
      g.beginPath();
      g.ellipse(
        s.x - s.uy * o,
        s.y + s.ux * o * 0.85,
        3 + hash(i, h + 64) * 6,
        2 + hash(i, h + 65) * 3.5,
        Math.atan2(s.uy, s.ux),
        0,
        7,
      );
      g.fill();
    }
    // grit
    L.forEach((s, i) => {
      if (s.bridge || !inB(s, 6)) return;
      for (let q = 0; q < 2; q++) {
        const o = (hash(i, h + 71 + q) - 0.5) * s.r * 1.8;
        const a = (hash(i, h + 73 + q) - 0.5) * 4;
        g.fillStyle =
          hash(i, h + 75 + q) < 0.55
            ? "rgba(70,56,36,.3)"
            : "rgba(246,238,208,.34)";
        g.fillRect(s.x - s.uy * o + s.ux * a, s.y + s.ux * o + s.uy * a, 1, 1);
      }
    });
  }
  g.restore();
  g.lineCap = "round";
  for (const { r, h } of vis) {
    const L = r.samples;
    const cart = r.kind !== "spur" && r.kind !== "lane";
    // tufts along the verges and, on a cart road, down its crown
    const dark = new Path2D();
    const lite = new Path2D();
    L.forEach((s, i) => {
      if (s.bridge || !inB(s, 12)) return;
      for (let k = 0; k < 2; k++) {
        if (hash(i * 2 + k, h + 7) > 0.5) continue;
        const o = (k ? -1 : 1) * (s.r * 0.9 + hash(i, k + h) * 7 - 2);
        tuft(
          hash(i, h + 81 + k) < 0.55 ? dark : lite,
          s.x - s.uy * o,
          s.y + s.ux * o * 0.85,
          i,
          k + h,
        );
      }
      if (cart && hash(i, h + 85) < 0.1)
        tuft(
          hash(i, h + 88) < 0.5 ? dark : lite,
          s.x + (hash(i, h + 86) - 0.5) * 4,
          s.y + (hash(i, h + 87) - 0.5) * 3,
          i,
          h,
        );
    });
    g.lineWidth = 0.95;
    g.strokeStyle = TUFT_DARK;
    g.stroke(dark);
    g.strokeStyle = TUFT_LITE;
    g.stroke(lite);
    for (let i = 0; i < L.length; i += 3) {
      const s = L[i]!;
      if (s.bridge || !inB(s, 10) || hash(i, h + 3) > 0.3) continue;
      const o = (hash(i, h + 4) - 0.5) * s.r * 1.9;
      const t = hash(i, h + 6);
      const h5 = hash(i, h + 5);
      stone(
        g,
        s.x - s.uy * o,
        s.y + s.ux * o * 0.85,
        1.3 + h5 * h5 * 3.6,
        t,
        t * 3,
      );
    }
  }
}

/**
 * Bridges: weathered planks, piles where they meet the bank, a rope rail; under
 * snow, a soft band of it along the deck's edges (the trodden middle shows its
 * boards), on the piles and along the rails. → whether any was drawn.
 */
export function paintBridges(
  g: Ctx,
  roads: readonly Road[],
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
  snow: boolean,
): boolean {
  const inB = inBox(bx0, by0, bx1, by1);
  let any = false;
  for (const r of visibleRoads(roads, bx0, by0, bx1, by1)) {
    const h = roadHash(r.key);
    const list = r.samples;
    // the snow of the whole bridge, laid over its planks as one wash
    const drift = snow ? new Path2D() : null;
    const railSnow = snow ? new Path2D() : null;
    for (let i = 0; i < list.length; i += 2) {
      const s = list[i]!;
      if (!s.bridge || !inB(s, 40)) continue;
      const t = hash(i, h + 11);
      const bw = r.kind === "link" ? 22 : 20;
      g.save();
      g.translate(s.x, s.y);
      g.rotate(Math.atan2(s.uy, s.ux));
      g.fillStyle = "rgba(20,40,55,.3)";
      g.fillRect(-4, bw - 2, 9, 10);
      g.fillStyle = `rgb(${(118 + t * 30) | 0},${(100 + t * 24) | 0},${(76 + t * 18) | 0})`;
      g.fillRect(-4, -bw, 8, bw * 2);
      g.strokeStyle = INK;
      g.lineWidth = 0.9;
      g.strokeRect(-4, -bw, 8, bw * 2);
      const prev = list[Math.max(0, i - 2)]!;
      const nxt = list[Math.min(list.length - 1, i + 2)]!;
      const pile = prev.bridge !== nxt.bridge || hash(i, h + 12) < 0.07;
      if (drift && railSnow) {
        const rot = Math.atan2(s.uy, s.ux);
        for (const side of [-1, 1]) {
          // across the deck: (-uy, ux)
          const at = (d: number) =>
            [s.x - s.uy * side * d, s.y + s.ux * side * d] as const;
          const [ex, ey] = at(bw - 1.5 - hash(i, h + 14 + side) * 2.5);
          dab(drift, ex, ey, 6, 2.6 + hash(i, h + 17 + side) * 3.2, rot);
          if (pile) {
            const [px, py] = at(bw + 6);
            dab(drift, px + s.ux * 0.5, py + s.uy * 0.5, 2.8, 4.2, rot);
          }
          // on the rail, broken where it has slid off
          if (hash(i, h + 20 + side) < 0.78) {
            const [rx, ry] = at(bw + 4);
            railSnow.moveTo(rx - s.ux * 3.5, ry - s.uy * 3.5 - 1.3);
            railSnow.lineTo(rx + s.ux * 4.5, ry + s.uy * 4.5 - 1.3);
          }
        }
      }
      if (pile) {
        g.fillStyle = "#4e3e2c";
        g.fillRect(-2, -bw - 10, 5, 12);
        g.fillRect(-2, bw - 2, 5, 12);
        g.strokeStyle = INK;
        g.strokeRect(-2, -bw - 10, 5, 12);
        g.strokeRect(-2, bw - 2, 5, 12);
      }
      g.strokeStyle = "rgba(86,70,50,.9)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(-4, -bw - 4);
      g.lineTo(5, -bw - 4);
      g.moveTo(-4, bw + 4);
      g.lineTo(5, bw + 4);
      g.stroke();
      g.restore();
      any = true;
    }
    if (drift && railSnow) {
      g.save();
      g.translate(0.9, 1.3);
      g.fillStyle = SNOW_SHADE;
      g.fill(drift);
      g.restore();
      g.fillStyle = SNOW;
      g.fill(drift);
      g.lineCap = "round";
      g.lineWidth = 1.5;
      g.strokeStyle = "rgba(246,248,250,.95)";
      g.stroke(railSnow);
    }
  }
  return any;
}

/** A square's outline, a wobbly ring → that ring grown by some px. */
function squareRing(q: Square): (grow: number) => Path2D {
  const rnd = seeded(strHash(`sqr:${q.key}`));
  const n = 18;
  const f = Array.from({ length: n }, () => SQUARE_PAVED - 0.12 + rnd() * 0.12);
  return (grow) =>
    ring(
      f.map((k, i) => {
        const a = (i / n) * 6.2832;
        return [
          q.x + Math.cos(a) * (q.r * k + grow),
          q.y + Math.sin(a) * (q.r * k + grow) * SQUARE_FLAT,
        ] as const;
      }),
    );
}

/**
 * A square's worn verge: painted under the roads, so a road runs into the square without an edge across it.
 * Under snow it is the cool shade of the snow's edge.
 */
export function paintSquareVerge(g: Ctx, q: Square, snow: boolean): void {
  const at = squareRing(q);
  g.fillStyle = snow ? "rgba(150,172,208,.13)" : "rgba(156,146,92,.2)";
  g.fill(at(15));
  g.fillStyle = snow ? "rgba(150,172,208,.2)" : "rgba(150,134,88,.3)";
  g.fill(at(7));
  g.fillStyle = snow ? "rgba(118,138,176,.16)" : "rgba(110,94,62,.2)";
  g.fill(at(1.6));
}

/**
 * A district square: packed earth, and rings of old flagstones laid round its
 * middle (round the fire, where it burns), breaking up toward the edge —
 * moss, cracks, tufts between them, a few loose stones. Under snow the paving
 * is dusted: snow in the joints, drifts over the stones toward the edge and
 * the lee (lower right), the trodden middle showing stone.
 */
export function paintSquare(g: Ctx, q: Square, snow: boolean): void {
  const rnd = seeded(strHash(`sq:${q.key}`));
  const body = squareRing(q)(0);
  const SQ = 0.74;
  // snow lets the roads' tracks show faintly through, running on into the square
  g.fillStyle = snow ? "rgba(236,240,244,.6)" : ROAD_EARTH;
  g.fill(body);
  const drift = snow ? new Path2D() : null;
  g.save();
  g.clip(body);
  for (let i = 0; i < 60 * (q.r / 140) ** 2; i++) {
    const a = rnd() * 7;
    const d = Math.sqrt(rnd()) * q.r;
    const lit = rnd() < 0.5;
    g.fillStyle = snow
      ? lit
        ? "rgba(246,248,250,.3)"
        : "rgba(150,172,208,.13)"
      : lit
        ? "rgba(232,218,176,.2)"
        : "rgba(118,98,64,.13)";
    g.beginPath();
    g.ellipse(
      q.x + Math.cos(a) * d,
      q.y + Math.sin(a) * d * 0.92,
      8 + rnd() * 16,
      4 + rnd() * 9,
      rnd() * 3,
      0,
      7,
    );
    g.fill();
  }
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 7;
    const k = 0.95 + rnd() * 0.1;
    const deep = rnd() < 0.5;
    g.fillStyle = snow
      ? deep
        ? "rgba(246,248,250,.8)"
        : "rgba(236,240,244,.7)"
      : deep
        ? "rgba(122,134,74,.8)"
        : "rgba(140,148,84,.7)";
    g.beginPath();
    g.ellipse(
      q.x + Math.cos(a) * q.r * k,
      q.y + Math.sin(a) * q.r * k * 0.92,
      4 + rnd() * 8,
      2.5 + rnd() * 4,
      a + 1.57,
      0,
      7,
    );
    g.fill();
  }
  // the bedding the stones lie in (under snow: trodden to slush)
  g.fillStyle = snow ? "rgba(140,128,110,.34)" : "rgba(104,88,60,.2)";
  g.beginPath();
  g.ellipse(q.x, q.y, q.r * 0.7, q.r * 0.7 * SQ, 0, 0, 7);
  g.fill();
  if (q.camp) {
    const gr = g.createRadialGradient(q.x, q.y, 6, q.x, q.y, 46);
    gr.addColorStop(0, "rgba(58,48,36,.42)");
    gr.addColorStop(1, "rgba(58,48,36,0)");
    g.fillStyle = gr;
    g.fillRect(q.x - 50, q.y - 50, 100, 100);
  }
  const step = 15.5;
  const tufts: [number, number][] = [];
  for (let rr = q.camp ? 38 : 12; rr < q.r * 0.93; rr += step) {
    let a = rnd() * 6.2832;
    const end = a + 6.2832;
    while (a < end - 0.02) {
      const wdt = 15 + rnd() * 15;
      const da = Math.min(end - a, wdt / rr);
      const am = a + da / 2;
      const f = rr / q.r;
      const x = q.x + Math.cos(am) * (rr + step / 2);
      const y = q.y + Math.sin(am) * (rr + step / 2) * SQ;
      const keep =
        (1 - ss(0.42, 0.92, f + (vnoise(x / 34 + 7, y / 34) - 0.5) * 0.5)) *
        (vnoise(x / 50 + 91, y / 50 + 3) > 0.3 ? 1 : 0.2);
      const u = rnd();
      const v0 = rnd();
      const c1 = rnd();
      const c2 = rnd();
      const c3 = rnd();
      const c4 = rnd();
      const mo = rnd();
      const cr = rnd();
      if (u < keep) {
        const gp = 1.1 / rr;
        const at = (ang: number, rad: number, j: number) =>
          [
            q.x + Math.cos(ang) * rad + (j - 0.5) * 2.2,
            q.y + Math.sin(ang) * rad * SQ + (j - 0.5) * 1.6,
          ] as const;
        const jr = (c3 - 0.5) * 3.4;
        const i0 = rr + 1 + c1 * 1.8 + jr;
        const o0 = rr + step - 1 - c2 * 1.8 + jr;
        const p1 = at(am, i0 - 0.4, c3);
        const p4 = at(am, o0 + 0.6, c4);
        const p5 = at(a + gp, o0, c4);
        const pts = [
          at(a + gp, i0, c1),
          p1,
          at(a + da - gp, i0, c2),
          at(a + da - gp, o0, c3),
          p4,
          p5,
        ];
        const path = new Path2D();
        pts.forEach(([px, py], i) =>
          i ? path.lineTo(px, py) : path.moveTo(px, py),
        );
        path.closePath();
        g.fillStyle = "rgba(48,40,28,.3)";
        g.save();
        g.translate(1, 1.3);
        g.fill(path);
        g.restore();
        const v = 0.84 + v0 * 0.22;
        const warm = c4 < 0.35 ? 12 : 0;
        g.fillStyle = `rgb(${((178 + warm) * v) | 0},${((168 + warm * 0.4) * v) | 0},${(146 * v) | 0})`;
        g.lineJoin = "round";
        g.fill(path);
        g.save();
        g.clip(path);
        g.fillStyle = snow ? "rgba(246,248,250,.5)" : "rgba(255,250,232,.2)";
        g.beginPath();
        g.ellipse(x - wdt * 0.25, y - 4, wdt * 0.45, 4, 0, 0, 7);
        g.fill();
        g.fillStyle = "rgba(60,50,36,.16)";
        g.beginPath();
        g.ellipse(x + wdt * 0.3, y + 4, wdt * 0.5, 4, 0, 0, 7);
        g.fill();
        const sd = (v0 * 1e4) | 0;
        for (let k = 0; k < 5; k++) {
          g.fillStyle = k % 2 ? "rgba(50,42,30,.25)" : "rgba(255,250,235,.3)";
          g.fillRect(
            x + (hash(k, sd) - 0.5) * wdt * 0.8,
            y + (hash(k + 9, sd) - 0.5) * step * 0.6,
            1,
            1,
          );
        }
        g.restore();
        g.strokeStyle = "rgba(52,42,30,.62)";
        g.lineWidth = 0.85;
        g.stroke(path);
        if (cr < 0.14) {
          g.strokeStyle = "rgba(52,42,30,.5)";
          g.lineWidth = 0.7;
          g.beginPath();
          g.moveTo(p1[0], p1[1]);
          g.lineTo(x + (c1 - 0.5) * 4, y + (c2 - 0.5) * 2);
          g.lineTo(p4[0] + (c3 - 0.5) * 6, p4[1]);
          g.stroke();
        }
        if (drift) {
          // how deep the snow lies here: more toward the edge and the lee
          const lee = (x - q.x + (y - q.y) / SQ) / (q.r * 1.41);
          const deep = ss(0.45, 1, f + lee * 0.35 + (c2 - 0.5) * 0.3);
          if (deep > 0.1)
            dab(
              drift,
              x + (c1 - 0.5) * wdt * 0.3 + 1,
              y + (c3 - 0.5) * 3 + 1,
              wdt * (0.2 + 0.4 * deep),
              step * (0.2 + 0.3 * deep),
              am + 1.57,
            );
        }
        if (mo < 0.22) {
          g.fillStyle = snow ? SNOW : "rgba(98,112,60,.75)";
          for (let k = 0; k < 4; k++) {
            g.beginPath();
            g.arc(
              p5[0] + hash(k, 3) * 5,
              p5[1] - hash(k, 4) * 3,
              0.9 + hash(k, 5) * 1.2,
              0,
              7,
            );
            g.fill();
          }
        }
      } else if (u < keep + 0.3 && f > 0.45) tufts.push([x, y]);
      a += da;
    }
  }
  if (drift) {
    // every drift as one wash, its shade to the lower right
    g.save();
    g.translate(1.1, 1.5);
    g.fillStyle = SNOW_SHADE;
    g.fill(drift);
    g.restore();
    g.fillStyle = SNOW;
    g.fill(drift);
  }
  g.restore();
  const dark = new Path2D();
  const lite = new Path2D();
  // under snow only a few tufts poke through, dry
  const few = snow ? 5 : 1;
  tufts.forEach(([x, y], i) => {
    if (i % few === 0) tuft(i % 2 ? dark : lite, x, y, i, 5);
  });
  for (let i = 0; i < 40; i++) {
    const a = rnd() * 7;
    const k = 0.9 + rnd() * 0.16;
    if (i % few) continue;
    tuft(
      i % 2 ? dark : lite,
      q.x + Math.cos(a) * q.r * k,
      q.y + Math.sin(a) * q.r * k * 0.92,
      i,
      11,
    );
  }
  g.lineWidth = 0.95;
  g.lineCap = "round";
  g.strokeStyle = snow ? STRAW_DARK : TUFT_DARK;
  g.stroke(dark);
  g.strokeStyle = snow ? STRAW_LITE : TUFT_LITE;
  g.stroke(lite);
  const caps = new Path2D();
  for (let i = 0; i < 14; i++) {
    const a = rnd() * 7;
    const d = (0.3 + rnd() * 0.65) * q.r;
    const t = rnd();
    const sz = rnd();
    const x = q.x + Math.cos(a) * d;
    const y = q.y + Math.sin(a) * d * 0.9;
    const rad = 1.4 + sz * sz * 3;
    stone(g, x, y, rad, t, t * 3);
    if (snow) snowCap(caps, x, y, rad, t * 3);
  }
  if (snow) {
    g.fillStyle = SNOW;
    g.fill(caps);
  }
}

/**
 * An empty lot: a fenced patch of turned earth with weeds and a bare stake — room for the next app.
 * Under snow the patch is snowed in (cool shade at its lower edge, a few dry stalks), snow on its
 * posts, rails and board; the fence itself stands as in any other month.
 */
export function paintLot(g: Ctx, p: Plot, snow: boolean): void {
  const rnd = seeded(strHash(`lot:${p.id}`));
  const [x0, y0, x1, y1] = lotPatch(p);
  const w = x1 - x0;
  if (snow) {
    // its own stream: the fence's must not change with the season
    g.fillStyle = "rgba(150,172,208,.34)";
    blob(
      g,
      p.x + 2,
      (y0 + y1) / 2 + 2.5,
      w * 0.52 + 2,
      seeded(strHash(`lot-snow:${p.id}`)),
      12,
      0.18,
    );
    g.fill();
  }
  g.fillStyle = snow ? "rgba(246,248,250,.88)" : "rgba(120,100,64,.32)";
  blob(g, p.x, (y0 + y1) / 2, w * 0.52, rnd, 12, 0.18);
  g.fill();
  for (let i = 0; i < 26; i++) {
    const x = x0 + rnd() * w;
    const y = y0 + rnd() * (y1 - y0);
    const dark = rnd() < 0.5;
    const dx = (rnd() - 0.5) * 4;
    const dy = 4 + rnd() * 5;
    if (snow && i % 3) continue;
    g.strokeStyle = snow
      ? dark
        ? STRAW_DARK
        : STRAW_LITE
      : dark
        ? "rgba(70,82,40,.65)"
        : "rgba(150,150,90,.6)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx, y - dy);
    g.stroke();
  }
  const post = (x: number, y: number) => {
    g.fillStyle = "#6d5638";
    g.fillRect(x - 2, y - 14, 4, 14);
    g.strokeStyle = INK;
    g.lineWidth = 0.8;
    g.strokeRect(x - 2, y - 14, 4, 14);
    if (snow) {
      g.fillStyle = SNOW;
      g.beginPath();
      g.ellipse(x, y - 14.4, 3.1, 1.7, 0, 0, 7);
      g.fill();
    }
  };
  const rail = (ax: number, ay: number, bx: number, by: number) => {
    g.strokeStyle = "rgba(122,100,70,.95)";
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(ax, ay - 10);
    g.lineTo(bx, by - 10);
    g.moveTo(ax, ay - 5);
    g.lineTo(bx, by - 5);
    g.stroke();
    if (snow) {
      // snow along the top rail (a side rail is seen end on: on its near half)
      const cap = g.lineCap;
      g.strokeStyle = SNOW;
      g.lineWidth = 1.2;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(ax + (bx - ax) * 0.12, ay + (by - ay) * 0.12 - 11.2);
      g.lineTo(ax + (bx - ax) * 0.8, ay + (by - ay) * 0.8 - 11.2);
      g.stroke();
      g.lineCap = cap;
    }
  };
  const n = Math.max(2, Math.round(w / 34));
  for (let i = 0; i <= n; i++) {
    const x = x0 + (w * i) / n;
    if (i < n && rnd() > 0.2) rail(x, y0, x0 + (w * (i + 1)) / n, y0);
    post(x, y0);
  }
  for (const x of [x0, x1]) {
    if (rnd() > 0.25) rail(x, y0, x, y1 - 14);
    post(x, (y0 + y1 - 14) / 2);
    post(x, y1 - 14);
  }
  g.fillStyle = "#7b6549";
  g.fillRect(p.x + w * 0.22 - 1.5, y1 - 34, 3, 30);
  g.fillStyle = "#e8dcc0";
  g.beginPath();
  g.roundRect(p.x + w * 0.22 - 9, y1 - 40, 18, 11, 2);
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 0.9;
  g.stroke();
  if (snow) {
    g.fillStyle = SNOW;
    g.beginPath();
    g.ellipse(p.x + w * 0.22, y1 - 40.4, 8.4, 2.1, 0, 0, 7);
    g.fill();
  }
}

export const SIGN_FONT = "800 14px Nunito, sans-serif";

/** A building's signpost as the sign painter sees it. */
export interface SignInfo {
  readonly x: number;
  readonly y: number;
  readonly name: string;
  /** Half the board's width + 4 (placement's `signHalfWidth`). */
  readonly signHalf: number;
  /** How far the post grows so the board clears the buildings in front, px. */
  readonly lift: number;
  /** The icon tile's colour. */
  readonly tile: string;
  /** The app's glyph, white, square. */
  readonly glyph: CanvasImageSource;
  /**
   * The time of day's light on the sign, multiplied over post and board (null by day): signs are drawn
   * above the scene's own tint so they stay readable, so they take a softer one of their own.
   */
  readonly light: string | null;
}

/** The sign's light per time of day: softer than the scene's tint, so the name still reads. */
export const SIGN_LIGHT = {
  day: null,
  dusk: "#f4d6bc",
  night: "#8794bd",
} as const;

/** The signpost; hover 0..1 lifts and brightens the board. The name is fitted to the board placement reserved. */
export function drawSign(g: Ctx, s: SignInfo, hover: number): void {
  g.save();
  g.translate(s.x, s.y);
  g.fillStyle = "rgba(30,30,20,.28)";
  g.beginPath();
  g.ellipse(5, 1, 12, 4, 0, 0, 7);
  g.fill();
  const post = 38 + s.lift;
  g.fillStyle = "#6d5638";
  g.fillRect(-2.5, -post, 5, post);
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.strokeRect(-2.5, -post, 5, post);
  g.font = SIGN_FONT;
  const bw = (s.signHalf - 4) * 2;
  const room = bw - 44;
  const tw = g.measureText(s.name).width;
  const bx = -bw / 2;
  const by = -68 - s.lift - 3 * hover;
  g.fillStyle = "rgba(30,25,15,.3)";
  g.beginPath();
  g.roundRect(bx + 2, by + 3, bw, 30, 4);
  g.fill();
  g.fillStyle = "#5a4630";
  g.beginPath();
  g.roundRect(bx - 2, by - 2, bw + 4, 34, 5);
  g.fill();
  g.fillStyle = "#ece0c2";
  g.beginPath();
  g.roundRect(bx, by, bw, 30, 3.5);
  g.fill();
  if (hover > 0) {
    g.globalAlpha *= hover;
    g.fillStyle = "#f8f0dc";
    g.fill();
    g.globalAlpha /= hover;
  }
  // the board darkens toward its foot: a gradient over the board's own path, so
  // the shade keeps to its rounded edge whatever the board's width
  const foot = g.createLinearGradient(0, by, 0, by + 30);
  foot.addColorStop(0.6, "rgba(120,96,60,0)");
  foot.addColorStop(1, "rgba(120,96,60,.18)");
  g.fillStyle = foot;
  g.fill();
  g.fillStyle = s.tile;
  g.beginPath();
  g.roundRect(bx + 5, by + 4, 22, 22, 4);
  g.fill();
  g.drawImage(s.glyph, bx + 8, by + 7.5, 16, 16);
  g.fillStyle = "#2e2418";
  g.textAlign = "left";
  g.textBaseline = "middle";
  if (tw > room) {
    g.translate(bx + 33, by + 16);
    g.scale(room / tw, 1);
    g.fillText(s.name, 0, 0);
  } else g.fillText(s.name, bx + 33, by + 16);
  g.restore();
  if (s.light) {
    // the light falls on post and board alone; a hovered sign is lit a little, as by a lantern
    g.save();
    g.translate(s.x, s.y);
    g.globalCompositeOperation = "multiply";
    g.fillStyle = s.light;
    g.fillRect(-3, -38 - s.lift, 6, 39 + s.lift);
    g.beginPath();
    g.roundRect(bx - 2.5, by - 2.5, bw + 5, 35, 5);
    g.fill();
    if (hover > 0) {
      g.globalCompositeOperation = "lighter";
      g.globalAlpha *= 0.18 * hover;
      g.fillStyle = "#ffd9a0";
      g.fill();
    }
    g.restore();
  }
}

/**
 * An empty lot coming back to life — drawn over it while the mouse rests on
 * it (or the hero stands on it), saying a click (or E) gives it back to
 * nature: a green wash over the turned earth and shoots pushing up through
 * it, each in its own turn, swaying; the tallest open a flower. `grow` 0..1
 * (eased by the caller), `t` seconds (0: still). Under snow: a thawed
 * patch and a few dry stalks with seed heads, no green.
 */
export function paintLotSprouts(
  g: Ctx,
  p: Plot,
  grow: number,
  t: number,
  snow: boolean,
): void {
  const rnd = seeded(strHash(`sprouts:${p.id}`));
  const [x0, y0, x1, y1] = lotPatch(p);
  const w = x1 - x0;
  g.save();
  g.fillStyle = snow
    ? `rgba(172,152,108,${0.26 * grow})`
    : `rgba(118,170,72,${0.3 * grow})`;
  blob(g, p.x, (y0 + y1) / 2, w * 0.5 * (0.7 + 0.3 * grow), rnd, 12, 0.2);
  g.fill();
  const shoots = Array.from({ length: Math.max(9, Math.round(w / 9)) }, () => ({
    x: x0 + 6 + rnd() * (w - 12),
    y: y0 + 8 + rnd() * (y1 - y0 - 10),
    h: 9 + rnd() * 15,
    d: rnd(),
    ph: rnd() * 6.28,
    lean: (rnd() - 0.5) * 0.35,
    bloom: rnd() < 0.35 ? (rnd() < 0.5 ? "#f2d35b" : "#f4a3b4") : null,
  })).sort((a, b) => a.y - b.y);
  g.lineCap = "round";
  for (const s of shoots) {
    if (snow && s.ph > 2.7) continue; // sparse
    const k = Math.max(0, Math.min(1, (grow - 0.45 * s.d) / 0.55));
    if (k <= 0) continue;
    const h = s.h * k;
    const a = s.lean + Math.sin(t * 1.8 + s.ph) * 0.07 * k;
    const tx = s.x + Math.sin(a) * h;
    const ty = s.y - Math.cos(a) * h;
    g.strokeStyle = snow ? "#8a744a" : "#4f7a2c";
    g.lineWidth = snow ? 1.2 : 1.6;
    g.beginPath();
    g.moveTo(s.x, s.y);
    g.quadraticCurveTo(s.x + Math.sin(a) * h * 0.3, s.y - h * 0.6, tx, ty);
    g.stroke();
    const leaf = Math.max(0, (k - 0.3) / 0.7) * 5;
    if (leaf > 0.3) {
      const ly = s.y - h * 0.55;
      const lx = s.x + Math.sin(a) * h * 0.5;
      g.fillStyle = snow ? "#b39c66" : "#7cb342";
      g.strokeStyle = snow ? "rgba(70,56,36,.6)" : "rgba(40,60,25,.6)";
      g.lineWidth = 0.6;
      for (const dir of [-1, 1]) {
        g.beginPath();
        g.ellipse(
          lx + dir * leaf * 0.8,
          ly - leaf * 0.2,
          leaf,
          leaf * 0.45,
          dir * -0.5 + a,
          0,
          7,
        );
        g.fill();
        g.stroke();
      }
    }
    if (s.bloom && k > 0.85) {
      const r = ((k - 0.85) / 0.15) * 2.6;
      g.fillStyle = snow ? "#cdbd92" : s.bloom;
      g.beginPath();
      g.arc(tx, ty, r, 0, 7);
      g.fill();
      g.fillStyle = "rgba(255,250,235,.9)";
      g.beginPath();
      g.arc(tx, ty, r * 0.35, 0, 7);
      g.fill();
    } else {
      g.fillStyle = snow ? "#a89060" : "#8fc456";
      g.beginPath();
      g.arc(tx, ty, 1.4 * k, 0, 7);
      g.fill();
    }
  }
  g.restore();
}
